// 請求書の作成・発行・再発行・取消（重要な処理はトランザクションで行う）
import fs from "node:fs/promises";
import path from "node:path";
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { calcInvoice, parseQuantity, qtyString, type Rounding, type PriceMode } from "../money";
import { invoiceSchema, firstError, type InvoiceInput } from "../schemas";
import { formatInvoiceNumber, sequenceScope } from "../numbering";
import { invoiceFolderSegments, invoicePdfName } from "../paths";
import { renderInvoiceHtml, type InvoiceView } from "../invoice-html";
import { getSettings, rootDir, type Settings } from "./settings";
import { htmlToPdf, pdfFontCss } from "./pdf";
import { recordFile, writeNoOverwrite } from "./files";
import { assetsDir } from "../env";
import { sha256 } from "../bank-csv";
import { todayJST } from "../dates";

export class UserError extends Error {}

type ItemRow = {
  siteName: string;
  workDateText: string;
  description: string;
  quantityX1000: number;
  unit: string;
  unitPrice: number;
  taxCategory: string;
  isDiscount: boolean;
};

export function computeItems(items: ItemRow[], priceMode: string, rounding: string) {
  const t = calcInvoice(items, { priceMode: priceMode as PriceMode, rounding: rounding as Rounding });
  return { totals: t, rows: items.map((it, i) => ({ ...it, amount: t.lineAmounts[i], sortOrder: i })) };
}

function parseInput(input: InvoiceInput) {
  const r = invoiceSchema.safeParse(input);
  if (!r.success) throw new UserError(firstError(r.error));
  const d = r.data;
  const items: ItemRow[] = d.items.map((it) => ({
    siteName: it.siteName,
    workDateText: it.workDateText,
    description: it.description,
    quantityX1000: parseQuantity(it.quantity),
    unit: it.unit,
    unitPrice: it.unitPrice,
    taxCategory: it.taxCategory,
    isDiscount: it.isDiscount,
  }));
  return { d, items };
}

/** 下書きを保存する（正式な請求書番号は消費しない） */
export async function saveDraft(id: number | null, input: InvoiceInput, opts: { sourceType?: string; copiedFromId?: number } = {}) {
  const { d, items } = parseInput(input);
  const s = await getSettings();
  const customer = await prisma.customer.findUnique({ where: { id: d.customerId } });
  if (!customer) throw new UserError("取引先が見つかりません");
  const { totals, rows } = computeItems(items, d.priceMode, s.taxRounding);
  const data = {
    customerId: d.customerId,
    billToName: d.billToName,
    honorific: d.honorific,
    contactName: d.contactName,
    issueDate: d.issueDate,
    subject: d.subject,
    periodStart: d.periodStart,
    periodEnd: d.periodEnd,
    dueDate: d.dueDate,
    paymentMethodText: d.paymentMethodText,
    issuerName: d.issuerName,
    bankAccountId: d.bankAccountId ?? null,
    notes: d.notes,
    priceMode: d.priceMode,
    taxRounding: s.taxRounding,
    subtotal: totals.subtotal,
    discountTotal: totals.discountTotal,
    taxTotal: totals.taxTotal,
    total: totals.total,
    breakdownJson: JSON.stringify(totals.breakdown),
  };
  return prisma.$transaction(async (tx) => {
    let invId: number;
    if (id) {
      const cur = await tx.invoice.findUnique({ where: { id } });
      if (!cur) throw new UserError("請求書が見つかりません");
      if (cur.status !== "DRAFT") throw new UserError("発行済みの請求書は直接変更できません。「修正して再発行」を使ってください。");
      await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
      await tx.invoice.update({ where: { id }, data: { ...data, items: { create: rows } } });
      invId = id;
    } else {
      const created = await tx.invoice.create({
        data: { ...data, status: "DRAFT", sourceType: opts.sourceType ?? (d.workLogIds.length ? "WORKLOG" : "MANUAL"), copiedFromId: opts.copiedFromId ?? null, items: { create: rows } },
      });
      invId = created.id;
    }
    await syncWorkLogLinks(tx, invId, d.workLogIds, d.customerId);
    return invId;
  });
}

/** 下書きと日報の紐付けを更新し、日報の請求状況を整える */
async function syncWorkLogLinks(tx: Tx, invoiceId: number, workLogIds: number[], customerId: number) {
  const existing = await tx.invoiceWorkLog.findMany({ where: { invoiceId } });
  const keep = new Set(workLogIds);
  const removed = existing.filter((e) => !keep.has(e.workLogId)).map((e) => e.workLogId);
  await tx.invoiceWorkLog.deleteMany({ where: { invoiceId, workLogId: { in: removed } } });
  const add = workLogIds.filter((w) => !existing.some((e) => e.workLogId === w));
  if (add.length) {
    const logs = await tx.workLog.findMany({ where: { id: { in: add }, deletedAt: null } });
    if (logs.length !== add.length) throw new UserError("削除された日報が含まれています");
    for (const l of logs) {
      if (l.customerId !== customerId) throw new UserError(`日報（${l.workDate}）の取引先が請求先と違います`);
      if (l.billingStatus === "BILLED") throw new UserError(`日報（${l.workDate}）はすでに請求済みです`);
    }
    for (const w of add) await tx.invoiceWorkLog.create({ data: { invoiceId, workLogId: w } });
  }
  await refreshWorkLogStatus(tx, [...removed, ...add]);
}

/** 日報の請求状況を紐付けから計算し直す */
export async function refreshWorkLogStatus(tx: Tx, workLogIds: number[]) {
  for (const id of [...new Set(workLogIds)]) {
    const links = await tx.invoiceWorkLog.findMany({ where: { workLogId: id }, include: { invoice: { select: { status: true } } } });
    const billed = links.some((l) => l.billedWorkLogId !== null && ["ISSUED", "ISSUING"].includes(l.invoice.status));
    const draft = links.some((l) => l.invoice.status === "DRAFT");
    await tx.workLog.update({ where: { id }, data: { billingStatus: billed ? "BILLED" : draft ? "IN_DRAFT" : "UNBILLED" } });
  }
}

/** 他の下書きにも紐付いている日報（警告用） */
export async function sharedDraftWarnings(invoiceId: number) {
  const links = await prisma.invoiceWorkLog.findMany({ where: { invoiceId }, select: { workLogId: true } });
  const others = await prisma.invoiceWorkLog.findMany({
    where: { workLogId: { in: links.map((l) => l.workLogId) }, invoiceId: { not: invoiceId }, invoice: { status: { in: ["DRAFT", "ISSUING", "ISSUED"] } } },
    include: { invoice: { select: { id: true, status: true, invoiceNumber: true } }, workLog: { select: { workDate: true } } },
  });
  return others.map((o) => ({ workDate: o.workLog.workDate, invoiceId: o.invoice.id, status: o.invoice.status, invoiceNumber: o.invoice.invoiceNumber }));
}

/** 発行前チェック（未入力項目） */
export async function issueChecks(id: number): Promise<{ errors: string[]; warnings: string[] }> {
  const inv = await prisma.invoice.findUnique({ where: { id }, include: { items: true, customer: true } });
  const s = await getSettings();
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!inv) return { errors: ["請求書が見つかりません"], warnings };
  if (!s.companyName) errors.push("会社名が未登録です（設定 → 会社情報）");
  if (!inv.billToName) errors.push("請求先名が未入力です");
  if (inv.items.length === 0) errors.push("明細がありません");
  if (inv.total <= 0) errors.push("請求金額が0円以下です");
  if (!inv.dueDate) warnings.push("支払期限が未入力です");
  if (!inv.bankAccountId) warnings.push("振込先が選ばれていません");
  if (!s.invoiceRegNo) warnings.push("適格請求書発行事業者登録番号が未登録です（登録番号のない請求書になります）");
  if (!s.sealFileId) warnings.push("角印が未登録です");
  if (inv.customer.status !== "ACTIVE") warnings.push("取引停止中の取引先です");
  const shared = await sharedDraftWarnings(id);
  for (const w of shared) warnings.push(`日報 ${w.workDate} は他の請求書（${w.invoiceNumber ?? "下書き #" + w.invoiceId}）にも含まれています`);
  return { errors, warnings };
}

async function sealSnapshot(s: Settings): Promise<string | null> {
  if (!s.sealFileId) return null;
  const f = await prisma.fileRecord.findUnique({ where: { id: s.sealFileId } });
  if (!f) return null;
  const buf = await fs.readFile(f.absPath).catch(() => null);
  if (!buf) return null;
  const dir = path.join(assetsDir(), "snapshots");
  await fs.mkdir(dir, { recursive: true });
  const p = path.join(dir, `seal_${sha256(buf).slice(0, 24)}${path.extname(f.absPath) || ".png"}`);
  try {
    await fs.writeFile(p, buf, { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  return p;
}

function companyOf(s: Settings) {
  return {
    companyName: s.companyName,
    tradeName: s.tradeName,
    representative: s.representative,
    issuerName: s.issuerName,
    postalCode: s.postalCode,
    address: s.address,
    phone: s.phone,
    fax: s.fax,
    email: s.email,
    invoiceRegNo: s.invoiceRegNo,
  };
}

/** 次の請求書番号を採番する（トランザクション内で呼ぶ） */
async function nextNumber(tx: Tx, issueDate: string, s: Settings): Promise<string> {
  const scopeKey = sequenceScope(issueDate, s);
  for (let i = 0; i < 1000; i++) {
    const seq = await tx.invoiceNumberSequence.upsert({ where: { scopeKey }, update: { lastNumber: { increment: 1 } }, create: { scopeKey, lastNumber: 1 } });
    const num = formatInvoiceNumber(issueDate, seq.lastNumber, s);
    const clash = await tx.invoice.findUnique({ where: { invoiceNumber: num } });
    if (!clash) return num;
  }
  throw new Error("請求書番号を採番できませんでした");
}

/**
 * 正式発行。
 * 1) トランザクションで番号採番・スナップショット保存・日報を請求済みにする（状態は「発行処理中」）
 * 2) PDFを作って保存し、ハッシュを記録して「発行済み」にする
 * 2 が失敗した場合は「発行処理中」のまま残り、番号は保持される（再利用しない）。retryIssue で復旧できる。
 */
export async function issueInvoice(id: number) {
  const { errors } = await issueChecks(id);
  if (errors.length) throw new UserError(errors.join(" / "));
  const s = await getSettings();
  const seal = await sealSnapshot(s);
  await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({ where: { id }, include: { customer: true, bankAccount: true, workLogLinks: { include: { workLog: true } } } });
    if (!inv) throw new UserError("請求書が見つかりません");
    if (inv.status !== "DRAFT") throw new UserError("この請求書はすでに発行されています");
    // 発行時に対象日報を再確認（二重請求防止）
    for (const l of inv.workLogLinks) {
      if (l.workLog.deletedAt) throw new UserError(`日報（${l.workLog.workDate}）は削除されています`);
      const other = await tx.invoiceWorkLog.findFirst({ where: { billedWorkLogId: l.workLogId } });
      if (other) throw new UserError(`日報（${l.workLog.workDate}）は別の請求書で請求済みです`);
    }
    const num = await nextNumber(tx, inv.issueDate, s);
    await tx.invoice.update({
      where: { id },
      data: {
        status: "ISSUING",
        invoiceNumber: num,
        version: 1,
        issueError: null,
        companySnapshot: JSON.stringify(companyOf(s)),
        customerSnapshot: JSON.stringify({ id: inv.customer.id, name: inv.customer.name, postalCode: inv.customer.postalCode, address: inv.customer.address, code: inv.customer.code }),
        bankSnapshot: inv.bankAccount ? JSON.stringify(inv.bankAccount) : null,
        sealSnapshotPath: seal,
        taxRounding: s.taxRounding,
      },
    });
    for (const l of inv.workLogLinks) {
      // UNIQUE 制約で、同じ日報の二重請求をデータベースでも防ぐ
      await tx.invoiceWorkLog.update({ where: { id: l.id }, data: { billedWorkLogId: l.workLogId } });
    }
    await refreshWorkLogStatus(tx, inv.workLogLinks.map((l) => l.workLogId));
    await audit("ISSUE_START", "Invoice", id, { after: { invoiceNumber: num } }, tx);
  });
  return finalizeIssue(id, "初版発行");
}

/** PDFを作成・保存して発行を完了する（失敗時の再実行にも使う） */
export async function finalizeIssue(id: number, reason = "") {
  const inv = await prisma.invoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!inv || inv.status !== "ISSUING" || !inv.invoiceNumber) throw new UserError("発行処理中の請求書ではありません");
  try {
    const view = await buildView(id);
    const html = renderInvoiceHtml(view, pdfFontCss());
    const pdf = await htmlToPdf(html, { pageNumbers: true, footerLabel: inv.invoiceNumber });
    const root = await rootDir();
    const target = await writeNoOverwrite(root, invoiceFolderSegments(inv.issueDate, inv.billToName), invoicePdfName(inv.issueDate, inv.billToName, inv.invoiceNumber, inv.version), pdf);
    await prisma.$transaction(async (tx) => {
      const f = await recordFile({ kind: "INVOICE_PDF", absPath: target, buf: pdf, mime: "application/pdf", invoiceId: id, version: inv.version, customerId: inv.customerId, docDate: inv.issueDate }, tx);
      const snapshot = JSON.stringify({ ...inv, items: inv.items });
      await tx.invoiceVersion.upsert({
        where: { invoiceId_version: { invoiceId: id, version: inv.version } },
        update: { snapshot, pdfFileId: f.id },
        create: { invoiceId: id, version: inv.version, snapshot, reason, pdfFileId: f.id },
      });
      await tx.invoice.update({ where: { id }, data: { status: "ISSUED", issuedAt: new Date(), issueError: null } });
      await audit("ISSUE_DONE", "Invoice", id, { after: { invoiceNumber: inv.invoiceNumber, version: inv.version, file: target, sha256: f.sha256 } }, tx);
    });
    return { ok: true as const, path: target };
  } catch (e) {
    const msg = (e as Error).message;
    await prisma.invoice.update({ where: { id }, data: { issueError: msg } });
    await audit("ISSUE_FAILED", "Invoice", id, { after: { error: msg } });
    throw new UserError(`請求書番号 ${inv.invoiceNumber} は確保しましたが、PDFの作成・保存に失敗しました：${msg}　原因を直してから「PDF作成を再実行」を押してください。`);
  }
}

/** 発行済み請求書を修正して再発行する（旧版のPDFと内容は残す） */
export async function reviseInvoice(id: number, input: InvoiceInput | null, reason: string) {
  if (!reason.trim()) throw new UserError("修正・再発行の理由を入力してください");
  const s = await getSettings();
  const seal = await sealSnapshot(s);
  await prisma.$transaction(async (tx) => {
    const cur = await tx.invoice.findUnique({ where: { id }, include: { items: true, bankAccount: true } });
    if (!cur || cur.status !== "ISSUED") throw new UserError("発行済みの請求書だけ再発行できます");
    const update: Record<string, unknown> = { status: "ISSUING", version: cur.version + 1, issueError: null };
    if (input) {
      const { d, items } = parseInput(input);
      if (d.customerId !== cur.customerId) throw new UserError("再発行で取引先は変更できません。取消して新しく作成してください。");
      const { totals, rows } = computeItems(items, d.priceMode, cur.taxRounding);
      await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
      await tx.invoiceItem.createMany({ data: rows.map((r) => ({ ...r, invoiceId: id })) });
      const bank = d.bankAccountId ? await tx.bankAccount.findUnique({ where: { id: d.bankAccountId } }) : null;
      Object.assign(update, {
        billToName: d.billToName,
        honorific: d.honorific,
        contactName: d.contactName,
        subject: d.subject,
        periodStart: d.periodStart,
        periodEnd: d.periodEnd,
        dueDate: d.dueDate,
        paymentMethodText: d.paymentMethodText,
        issuerName: d.issuerName,
        bankAccountId: d.bankAccountId ?? null,
        bankSnapshot: bank ? JSON.stringify(bank) : null,
        notes: d.notes,
        priceMode: d.priceMode,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        total: totals.total,
        breakdownJson: JSON.stringify(totals.breakdown),
        sealSnapshotPath: seal ?? cur.sealSnapshotPath,
      });
    }
    await tx.invoice.update({ where: { id }, data: update });
    await audit("REVISE", "Invoice", id, { before: { version: cur.version, total: cur.total, items: cur.items }, after: { version: cur.version + 1, ...(input ?? {}) }, reason }, tx);
  });
  return finalizeIssue(id, reason);
}

/** 取消（下書きの破棄も含む）。入金が充当されている場合は先に入金を取り消す必要がある。 */
export async function cancelInvoice(id: number, reason: string) {
  if (!reason.trim()) throw new UserError("取消の理由を入力してください");
  await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({ where: { id }, include: { allocations: true, workLogLinks: true } });
    if (!inv) throw new UserError("請求書が見つかりません");
    if (inv.status === "CANCELLED") throw new UserError("すでに取り消されています");
    if (inv.allocations.some((a) => a.status === "ACTIVE")) throw new UserError("この請求書には入金が登録されています。先に入金を取り消してください。");
    await tx.invoice.update({ where: { id }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason } });
    await tx.invoiceWorkLog.updateMany({ where: { invoiceId: id }, data: { billedWorkLogId: null } });
    await tx.paymentAdjustment.updateMany({ where: { invoiceId: id, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date() } });
    await refreshWorkLogStatus(tx, inv.workLogLinks.map((l) => l.workLogId));
    await audit("CANCEL", "Invoice", id, { before: { status: inv.status, invoiceNumber: inv.invoiceNumber, total: inv.total }, reason }, tx);
  });
}

/** 過去の請求書を複製して下書きを作る（日報の紐付けは複製しない） */
export async function copyInvoice(id: number) {
  const src = await prisma.invoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, customer: true } });
  if (!src) throw new UserError("請求書が見つかりません");
  const { calcDueDate } = await import("../dates");
  const today = todayJST();
  return saveDraft(
    null,
    {
      customerId: src.customerId,
      billToName: src.customer.name,
      honorific: src.honorific as "御中",
      contactName: src.contactName,
      issueDate: today,
      subject: src.subject,
      periodStart: null,
      periodEnd: null,
      dueDate: calcDueDate(today, src.customer),
      paymentMethodText: src.paymentMethodText,
      issuerName: src.issuerName,
      bankAccountId: src.bankAccountId,
      notes: src.notes,
      priceMode: src.priceMode as "EXCLUSIVE",
      items: src.items.map((i) => ({ siteName: i.siteName, workDateText: i.workDateText, description: i.description, unit: i.unit, unitPrice: i.unitPrice, isDiscount: i.isDiscount, taxCategory: i.taxCategory as "T10", quantity: qtyString(i.quantityX1000) })),
      workLogIds: [],
    },
    { sourceType: "COPY", copiedFromId: id },
  );
}

export async function imageDataUri(p: string | null | undefined): Promise<string | null> {
  if (!p) return null;
  const buf = await fs.readFile(p).catch(() => null);
  if (!buf) return null;
  const mime = buf[0] === 0x89 ? "image/png" : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

/** 印刷用の表示データ。発行済みは発行時点のスナップショットを使う（後から会社情報を変えても変わらない）。 */
export async function buildView(id: number, override?: { input: InvoiceInput }): Promise<InvoiceView> {
  const inv = await prisma.invoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, customer: true, bankAccount: true } });
  if (!inv) throw new UserError("請求書が見つかりません");
  const s = await getSettings();
  const frozen = inv.status !== "DRAFT" && !!inv.companySnapshot;
  const company = frozen ? JSON.parse(inv.companySnapshot!) : companyOf(s);
  const custSnap = frozen && inv.customerSnapshot ? JSON.parse(inv.customerSnapshot) : inv.customer;
  const bank = frozen ? (inv.bankSnapshot ? JSON.parse(inv.bankSnapshot) : null) : inv.bankAccount;
  let sealPath: string | null = null;
  if (frozen) sealPath = inv.sealSnapshotPath;
  else if (s.sealFileId) sealPath = (await prisma.fileRecord.findUnique({ where: { id: s.sealFileId } }))?.absPath ?? null;
  const logoPath = s.logoFileId ? ((await prisma.fileRecord.findUnique({ where: { id: s.logoFileId } }))?.absPath ?? null) : null;
  const breakdown = JSON.parse(inv.breakdownJson || "[]");
  const view: InvoiceView = {
    invoiceNumber: inv.invoiceNumber,
    version: inv.version,
    status: inv.status,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    subject: inv.subject,
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
    paymentMethodText: inv.paymentMethodText,
    notes: inv.notes,
    billTo: { name: inv.billToName, honorific: inv.honorific, contactName: inv.contactName, postalCode: custSnap.postalCode ?? "", address: custSnap.address ?? "" },
    company,
    bank,
    sealDataUri: await imageDataUri(sealPath),
    logoDataUri: frozen ? null : await imageDataUri(logoPath),
    items: inv.items,
    totals: { subtotal: inv.subtotal, discountTotal: inv.discountTotal, taxTotal: inv.taxTotal, total: inv.total, breakdown },
    priceMode: inv.priceMode,
  };
  if (override) {
    const { d, items } = parseInput(override.input);
    const { totals, rows } = computeItems(items, d.priceMode, s.taxRounding);
    Object.assign(view, { ...d, items: rows, totals, billTo: { ...view.billTo, name: d.billToName, honorific: d.honorific, contactName: d.contactName } });
  }
  return view;
}

/** 入力中の内容からプレビュー用の表示データを作る（保存しない） */
export async function previewView(input: InvoiceInput): Promise<InvoiceView> {
  const { d, items } = parseInput(input);
  const s = await getSettings();
  const customer = await prisma.customer.findUnique({ where: { id: d.customerId } });
  const bank = d.bankAccountId ? await prisma.bankAccount.findUnique({ where: { id: d.bankAccountId } }) : null;
  const { totals, rows } = computeItems(items, d.priceMode, s.taxRounding);
  const sealPath = s.sealFileId ? ((await prisma.fileRecord.findUnique({ where: { id: s.sealFileId } }))?.absPath ?? null) : null;
  const logoPath = s.logoFileId ? ((await prisma.fileRecord.findUnique({ where: { id: s.logoFileId } }))?.absPath ?? null) : null;
  return {
    invoiceNumber: null,
    version: 0,
    status: "DRAFT",
    issueDate: d.issueDate,
    dueDate: d.dueDate,
    subject: d.subject,
    periodStart: d.periodStart,
    periodEnd: d.periodEnd,
    paymentMethodText: d.paymentMethodText,
    notes: d.notes,
    billTo: { name: d.billToName, honorific: d.honorific, contactName: d.contactName, postalCode: customer?.postalCode ?? "", address: customer?.address ?? "" },
    company: companyOf(s),
    bank,
    sealDataUri: await imageDataUri(sealPath),
    logoDataUri: await imageDataUri(logoPath),
    items: rows,
    totals,
    priceMode: d.priceMode,
  };
}

/** 既存のPDF請求書を「過去の請求書」として登録する（原本は変更せずコピーを保存） */
export async function importPastInvoice(data: {
  customerId: number;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  subtotal: number;
  taxTotal: number;
  total: number;
  subject: string;
  pdf: Buffer;
  fileName: string;
}) {
  const customer = await prisma.customer.findUnique({ where: { id: data.customerId } });
  if (!customer) throw new UserError("取引先を選んでください");
  if (data.subtotal + data.taxTotal !== data.total) throw new UserError("税抜金額＋消費税が税込合計と一致しません");
  const num = data.invoiceNumber.trim();
  if (!num) throw new UserError("請求書番号を入力してください（元の請求書に番号がない場合は「旧-日付」など区別できる番号）");
  if (await prisma.invoice.findUnique({ where: { invoiceNumber: num } })) throw new UserError("同じ請求書番号がすでに登録されています");
  const root = await rootDir();
  const target = await writeNoOverwrite(root, invoiceFolderSegments(data.issueDate, customer.name), invoicePdfName(data.issueDate, customer.name, num, 1), data.pdf);
  const s = await getSettings();
  return prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.create({
      data: {
        status: "ISSUED",
        invoiceNumber: num,
        version: 1,
        customerId: customer.id,
        billToName: customer.name,
        honorific: customer.honorific,
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        subject: data.subject,
        subtotal: data.subtotal,
        taxTotal: data.taxTotal,
        total: data.total,
        breakdownJson: JSON.stringify([{ taxCategory: "T10", rate: 10, base: data.subtotal, tax: data.taxTotal, gross: data.total }]),
        companySnapshot: JSON.stringify(companyOf(s)),
        sourceType: "IMPORTED",
        issuedAt: new Date(),
        items: { create: [{ description: `過去の請求書（${data.fileName}）`, quantityX1000: 1000, unit: "式", unitPrice: data.subtotal, amount: data.subtotal, taxCategory: "T10" }] },
      },
    });
    const f = await recordFile({ kind: "IMPORTED_PDF", absPath: target, buf: data.pdf, mime: "application/pdf", invoiceId: inv.id, version: 1, customerId: customer.id, docDate: data.issueDate }, tx);
    await tx.invoiceVersion.create({ data: { invoiceId: inv.id, version: 1, snapshot: JSON.stringify(inv), reason: "既存PDFの取込", pdfFileId: f.id } });
    await audit("IMPORT_PDF", "Invoice", inv.id, { after: { invoiceNumber: num, total: data.total, file: target } }, tx);
    return inv.id;
  });
}
