// 入金登録・充当・取消・修正・返金・振込手数料などの調整（すべてトランザクション＋履歴）
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { paymentSchema, firstError, type PaymentInput } from "../schemas";
import { invoiceBalance } from "../payment-status";
import { todayJST } from "../dates";
import { UserError } from "./invoices";

async function outstandingOf(tx: Tx, invoiceId: number) {
  const inv = await tx.invoice.findUnique({ where: { id: invoiceId }, include: { allocations: true, adjustments: true } });
  if (!inv) throw new UserError("請求書が見つかりません");
  if (inv.status !== "ISSUED" && inv.status !== "ISSUING") throw new UserError(`請求書 ${inv.invoiceNumber ?? "#" + inv.id} は発行済みではありません`);
  return { inv, bal: invoiceBalance({ ...inv, allocations: inv.allocations, adjustments: inv.adjustments }, todayJST()) };
}

/**
 * 入金を正式登録する。
 * - 充当額の合計は入金額以下。残りは「未充当残高（過入金）」として入金に残る。
 * - 1件の請求書に充当できるのは未入金残高まで。
 * - 振込手数料：feeDecision=PENDING は「確認待ち」の調整として登録（入金済みにはしない）。APPROVED で当方負担として承認。
 */
export async function registerPayment(input: PaymentInput) {
  const r = paymentSchema.safeParse(input);
  if (!r.success) throw new UserError(firstError(r.error));
  const d = r.data;
  const allocs = d.allocations.filter((a) => a.amount > 0);
  const allocSum = allocs.reduce((s, a) => s + a.amount, 0);
  if (allocSum > d.amount) throw new UserError("請求書への充当額の合計が入金額を超えています");
  return prisma.$transaction(async (tx) => {
    let customerId = d.customerId ?? null;
    for (const a of allocs) {
      const { inv, bal } = await outstandingOf(tx, a.invoiceId);
      if (a.amount > bal.outstanding) throw new UserError(`請求書 ${inv.invoiceNumber} の未入金残高（${bal.outstanding.toLocaleString()}円）を超えて充当できません。超えた分は未充当残高として残せます。`);
      customerId = customerId ?? inv.customerId;
    }
    if (d.bankTransactionId) {
      const bt = await tx.bankTransaction.findUnique({ where: { id: d.bankTransactionId }, include: { payments: true } });
      if (!bt) throw new UserError("銀行明細が見つかりません");
      const used = bt.payments.filter((p) => p.status === "ACTIVE").reduce((s, p) => s + p.amount, 0);
      if (used + d.amount > bt.deposit) throw new UserError("銀行明細の入金額を超えて登録できません");
    }
    const pay = await tx.payment.create({
      data: {
        customerId,
        paymentDate: d.paymentDate,
        amount: d.amount,
        method: d.method,
        notes: d.notes,
        bankTransactionId: d.bankTransactionId ?? null,
        allocations: { create: allocs.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount })) },
      },
    });
    if (d.feeAmount > 0 && d.feeDecision !== "NONE") {
      const invId = d.feeInvoiceId ?? allocs[0]?.invoiceId;
      if (!invId) throw new UserError("振込手数料をどの請求書に対する差額として扱うか選んでください");
      const { bal } = await outstandingOf(tx, invId);
      if (d.feeAmount > bal.outstanding) throw new UserError("振込手数料が未入金残高を超えています");
      await tx.paymentAdjustment.create({
        data: {
          invoiceId: invId,
          type: "TRANSFER_FEE",
          amount: d.feeAmount,
          status: d.feeDecision === "APPROVED" ? "APPROVED" : "PENDING",
          decidedAt: d.feeDecision === "APPROVED" ? new Date() : null,
          notes: `入金#${pay.id} の振込手数料差引`,
        },
      });
    }
    if (d.bankTransactionId) await refreshBankTxStatus(tx, d.bankTransactionId);
    await audit("CREATE", "Payment", pay.id, { after: d }, tx);
    return pay.id;
  });
}

export async function refreshBankTxStatus(tx: Tx, bankTransactionId: number) {
  const bt = await tx.bankTransaction.findUnique({ where: { id: bankTransactionId }, include: { payments: true } });
  if (!bt || bt.status === "IGNORED") return;
  const used = bt.payments.filter((p) => p.status === "ACTIVE").reduce((s, p) => s + p.amount, 0);
  const status = used === 0 ? "UNMATCHED" : used >= bt.deposit ? "MATCHED" : "PARTIAL";
  await tx.bankTransaction.update({ where: { id: bankTransactionId }, data: { status } });
}

/** 入金取消（履歴は残す。チェックを外しても削除はしない） */
export async function cancelPayment(paymentId: number, reason: string) {
  if (!reason.trim()) throw new UserError("取消の理由を入力してください");
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { allocations: true } });
    if (!p || p.status !== "ACTIVE") throw new UserError("取り消せる入金が見つかりません");
    const refunds = await tx.payment.count({ where: { refundOfId: paymentId, status: "ACTIVE" } });
    if (refunds) throw new UserError("この入金には返金が登録されています。先に返金を取り消してください。");
    await tx.payment.update({ where: { id: paymentId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason } });
    await tx.paymentAllocation.updateMany({ where: { paymentId, status: "ACTIVE" }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    // この入金で作った振込手数料の調整も取り消す
    await tx.paymentAdjustment.updateMany({ where: { notes: `入金#${paymentId} の振込手数料差引`, status: { in: ["PENDING", "APPROVED"] } }, data: { status: "CANCELLED", decidedAt: new Date() } });
    if (p.bankTransactionId) {
      await refreshBankTxStatus(tx, p.bankTransactionId);
      await tx.bankReconciliation.create({ data: { bankTransactionId: p.bankTransactionId, paymentId, action: "UNMATCH", detailJson: JSON.stringify({ reason }) } });
    }
    await audit("CANCEL", "Payment", paymentId, { before: p, reason }, tx);
  });
}

/** 入金の修正（入金日・金額・方法・備考）。修正前の内容は履歴に保存する。 */
export async function editPayment(paymentId: number, data: { paymentDate: string; amount: number; method: string; notes: string }, reason: string) {
  if (!reason.trim()) throw new UserError("修正の理由を入力してください");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.paymentDate)) throw new UserError("入金日を正しく入力してください");
  if (!Number.isSafeInteger(data.amount) || data.amount <= 0) throw new UserError("入金額は1円以上の整数で入力してください");
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { allocations: true } });
    if (!p || p.status !== "ACTIVE") throw new UserError("修正できる入金が見つかりません");
    const allocated = p.allocations.filter((a) => a.status === "ACTIVE").reduce((s, a) => s + a.amount, 0);
    if (data.amount < allocated) throw new UserError(`請求書への充当額（${allocated.toLocaleString()}円）より少なくできません。先に充当を減らすか、入金を取り消して登録し直してください。`);
    await tx.payment.update({ where: { id: paymentId }, data: { paymentDate: data.paymentDate, amount: data.amount, method: data.method, notes: data.notes } });
    await audit("EDIT", "Payment", paymentId, { before: { paymentDate: p.paymentDate, amount: p.amount, method: p.method, notes: p.notes }, after: data, reason }, tx);
  });
}

/** 未充当残高（過入金）を別の請求書に充当する */
export async function applyUnapplied(paymentId: number, invoiceId: number, amount: number) {
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { allocations: true } });
    if (!p || p.status !== "ACTIVE") throw new UserError("入金が見つかりません");
    const refunded = (await tx.payment.findMany({ where: { refundOfId: paymentId, status: "ACTIVE" } })).reduce((s, r) => s + r.amount, 0);
    const unapplied = p.amount - p.allocations.filter((a) => a.status === "ACTIVE").reduce((s, a) => s + a.amount, 0) - refunded;
    if (amount <= 0 || amount > unapplied) throw new UserError(`充当できるのは未充当残高（${unapplied.toLocaleString()}円）までです`);
    const { bal } = await outstandingOf(tx, invoiceId);
    if (amount > bal.outstanding) throw new UserError("請求書の未入金残高を超えています");
    await tx.paymentAllocation.create({ data: { paymentId, invoiceId, amount } });
    await audit("APPLY", "Payment", paymentId, { after: { invoiceId, amount } }, tx);
  });
}

/** 過入金の返金を記録する（未充当残高から差し引く） */
export async function refundPayment(paymentId: number, amount: number, date: string, notes: string) {
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { allocations: true } });
    if (!p || p.status !== "ACTIVE" || p.kind !== "RECEIPT") throw new UserError("入金が見つかりません");
    const refunded = (await tx.payment.findMany({ where: { refundOfId: paymentId, status: "ACTIVE" } })).reduce((s, r) => s + r.amount, 0);
    const unapplied = p.amount - p.allocations.filter((a) => a.status === "ACTIVE").reduce((s, a) => s + a.amount, 0) - refunded;
    if (amount <= 0 || amount > unapplied) throw new UserError(`返金できるのは未充当残高（${unapplied.toLocaleString()}円）までです`);
    const r = await tx.payment.create({ data: { kind: "REFUND", refundOfId: paymentId, customerId: p.customerId, paymentDate: date, amount, method: p.method, notes } });
    await audit("REFUND", "Payment", paymentId, { after: { refundId: r.id, amount, date } }, tx);
  });
}

/** 調整（振込手数料など）の承認・却下 */
export async function decideAdjustment(adjustmentId: number, decision: "APPROVED" | "REJECTED" | "CANCELLED") {
  await prisma.$transaction(async (tx) => {
    const a = await tx.paymentAdjustment.findUnique({ where: { id: adjustmentId } });
    if (!a) throw new UserError("調整が見つかりません");
    if (decision === "APPROVED") {
      if (a.status !== "PENDING") throw new UserError("確認待ちの調整だけ承認できます");
      const { bal } = await outstandingOf(tx, a.invoiceId);
      if (a.amount > bal.outstanding) throw new UserError("調整額が未入金残高を超えています");
    }
    await tx.paymentAdjustment.update({ where: { id: adjustmentId }, data: { status: decision, decidedAt: new Date() } });
    await audit("ADJUST_" + decision, "PaymentAdjustment", adjustmentId, { before: a }, tx);
  });
}

/** 請求書ごとの調整を新たに登録（値引き・貸倒れなど） */
export async function addAdjustment(invoiceId: number, type: string, amount: number, notes: string) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new UserError("調整額は1円以上の整数で入力してください");
  await prisma.$transaction(async (tx) => {
    await outstandingOf(tx, invoiceId);
    const a = await tx.paymentAdjustment.create({ data: { invoiceId, type, amount, notes, status: "PENDING" } });
    await audit("CREATE", "PaymentAdjustment", a.id, { after: { invoiceId, type, amount, notes } }, tx);
  });
}
