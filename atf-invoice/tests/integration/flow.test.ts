// 請求書作成から入金・取消・再発行・銀行照合・バックアップ復元までの結合テスト
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import iconv from "iconv-lite";
import { setupTestEnv } from "./setup";

const dir = setupTestEnv("flow");
const root = path.join(dir, "root");

// 環境変数を設定してから読み込む
const { prisma } = await import("@/lib/db");
const inv = await import("@/lib/services/invoices");
const pay = await import("@/lib/services/payments");
const wl = await import("@/lib/services/worklogs");
const q = await import("@/lib/services/queries");
const bank = await import("@/lib/services/bank");
const backup = await import("@/lib/services/backup");
const { closeBrowser } = await import("@/lib/services/pdf");
const { todayJST } = await import("@/lib/dates");

let customerId = 0;
let bankId = 0;

const baseInput = (items: { description: string; quantity: string; unitPrice: number }[], extra: Record<string, unknown> = {}) => ({
  customerId,
  billToName: "城本設備",
  honorific: "御中" as const,
  contactName: "",
  issueDate: "2026-11-30",
  subject: "11月分 工事代金",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  dueDate: "2026-12-31",
  paymentMethodText: "銀行振込",
  issuerName: "テスト担当",
  bankAccountId: bankId,
  notes: "",
  priceMode: "EXCLUSIVE" as const,
  items: items.map((i) => ({ siteName: "テスト現場", workDateText: "", unit: "人工", taxCategory: "T10" as const, isDiscount: false, ...i })),
  workLogIds: [] as number[],
  ...extra,
});
const sample = [
  { description: "作業費", quantity: "1", unitPrice: 18000 },
  { description: "交通費", quantity: "1", unitPrice: 1015 },
  { description: "作業費", quantity: "3", unitPrice: 18000 },
];

async function balanceOf(id: number) {
  const rows = await q.listInvoices({ id });
  return rows[0].bal;
}

beforeAll(async () => {
  await prisma.companySettings.create({ data: { id: 1, companyName: "テスト株式会社（架空）", issuerName: "テスト担当", pdfRootDir: root, setupCompleted: true } });
  bankId = (await prisma.bankAccount.create({ data: { bankName: "テスト銀行", branchName: "本店", accountNumber: "0000000", accountHolder: "テスト", isDefault: true } })).id;
  customerId = await wl.saveCustomer(null, {
    name: "城本設備", nameKana: "シロモトセツビ", honorific: "御中", closingDay: 31, payMonths: 1, payDay: 31, holidayAdjust: "NONE",
    defaultTaxRate: 10, transferFeeBearer: "CUSTOMER", sendMethod: "LINE", aliases: "ｼﾛﾓﾄｾﾂﾋﾞ(ｶ",
  });
});
afterAll(async () => {
  await closeBrowser();
  await prisma.$disconnect();
});

describe("請求書の発行", () => {
  let id = 0;
  it("下書き保存では番号を消費しない／添付請求書と同じ金額になる", async () => {
    id = await inv.saveDraft(null, baseInput(sample));
    const d = await prisma.invoice.findUniqueOrThrow({ where: { id } });
    expect(d.invoiceNumber).toBeNull();
    expect(d.subtotal).toBe(73015);
    expect(d.taxTotal).toBe(7302);
    expect(d.total).toBe(80317);
    expect(await prisma.invoiceNumberSequence.count()).toBe(0);
  });
  it("正式発行でPDFを自動保存し、ハッシュと版を記録する", async () => {
    const r = await inv.issueInvoice(id);
    expect(r.path).toBe(path.join(root, "請求書", "2026年", "11月", "城本設備", "20261130_城本設備_INV-202611-0001.pdf"));
    const pdf = fs.readFileSync(r.path);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const d = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { files: true, versions: true } });
    expect(d.status).toBe("ISSUED");
    expect(d.invoiceNumber).toBe("INV-202611-0001");
    expect(d.files[0].sha256).toHaveLength(64);
    expect(d.versions).toHaveLength(1);
    expect(d.companySnapshot).toContain("テスト株式会社");
  });
  it("二回目の発行は連番・既発行の請求書は直接変更できない", async () => {
    const id2 = await inv.saveDraft(null, baseInput([{ description: "作業費", quantity: "0.5", unitPrice: 18000 }]));
    await inv.issueInvoice(id2);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: id2 } })).invoiceNumber).toBe("INV-202611-0002");
    await expect(inv.saveDraft(id, baseInput(sample))).rejects.toThrow(/直接変更できません/);
  });
  it("会社情報を変えても発行済みの内容は変わらない（スナップショット）", async () => {
    await prisma.companySettings.update({ where: { id: 1 }, data: { companyName: "変更後の会社名" } });
    const v = await inv.buildView(id);
    expect(v.company.companyName).toBe("テスト株式会社（架空）");
    await prisma.companySettings.update({ where: { id: 1 }, data: { companyName: "テスト株式会社（架空）" } });
  });
  it("修正して再発行すると版番号が上がり、旧版PDFを残して _v2 で保存する", async () => {
    const before = await prisma.fileRecord.findFirstOrThrow({ where: { invoiceId: id } });
    const r = await inv.reviseInvoice(id, baseInput(sample, { notes: "備考を追加" }), "備考の追記");
    expect(path.basename(r.path)).toBe("20261130_城本設備_INV-202611-0001_v2.pdf");
    expect(fs.existsSync(before.absPath)).toBe(true);
    const d = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { versions: true } });
    expect(d.version).toBe(2);
    expect(d.invoiceNumber).toBe("INV-202611-0001");
    expect(d.versions).toHaveLength(2);
  });
  it("PDF保存に失敗したら『発行処理中』のまま番号を保持し、再実行で復旧できる", async () => {
    const badRoot = path.join(dir, "file-not-dir");
    fs.writeFileSync(badRoot, "x");
    await prisma.companySettings.update({ where: { id: 1 }, data: { pdfRootDir: badRoot } });
    const id3 = await inv.saveDraft(null, baseInput(sample));
    await expect(inv.issueInvoice(id3)).rejects.toThrow(/PDFの作成・保存に失敗/);
    const d = await prisma.invoice.findUniqueOrThrow({ where: { id: id3 } });
    expect(d.status).toBe("ISSUING");
    expect(d.invoiceNumber).toBe("INV-202611-0003");
    expect(d.issueError).toBeTruthy();
    await prisma.companySettings.update({ where: { id: 1 }, data: { pdfRootDir: root } });
    await inv.finalizeIssue(id3);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: id3 } })).status).toBe("ISSUED");
    // 取消しても番号は再利用しない
    await inv.cancelInvoice(id3, "テスト");
    const id4 = await inv.saveDraft(null, baseInput(sample));
    await inv.issueInvoice(id4);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: id4 } })).invoiceNumber).toBe("INV-202611-0004");
  });
  it("明細が多い場合は複数ページのPDFになる", async () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ description: `作業 ${i + 1} 日本語の明細テキスト`, quantity: "1", unitPrice: 1000 + i }));
    const id5 = await inv.saveDraft(null, baseInput(many));
    const r = await inv.issueInvoice(id5);
    const pdf = fs.readFileSync(r.path).toString("latin1");
    const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBeGreaterThanOrEqual(2);
  });
});

describe("入金テスト（第31章）", () => {
  const newIssued = async () => {
    const id = await inv.saveDraft(null, baseInput(sample));
    await inv.issueInvoice(id);
    return id;
  };
  it("ケース1：全額入金 → 未入金0円・入金済み", async () => {
    const id = await newIssued();
    await pay.registerPayment({ paymentDate: "2026-12-25", amount: 80317, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 80317 }] });
    const b = await balanceOf(id);
    expect(b.outstanding).toBe(0);
    expect(b.payStatus).toBe("PAID");
  });
  it("ケース2・3：一部入金 → 追加入金で入金済み", async () => {
    const id = await newIssued();
    await pay.registerPayment({ paymentDate: "2026-12-10", amount: 30000, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 30000 }] });
    let b = await balanceOf(id);
    expect(b.outstanding).toBe(50317);
    expect(b.payStatus).toBe("PARTIAL");
    await pay.registerPayment({ paymentDate: "2026-12-20", amount: 50317, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 50317 }] });
    b = await balanceOf(id);
    expect(b.outstanding).toBe(0);
    expect(b.payStatus).toBe("PAID");
  });
  it("ケース4：振込手数料330円差引 → 確認するまで入金済みにしない", async () => {
    const id = await newIssued();
    await pay.registerPayment({ paymentDate: "2026-12-25", amount: 79987, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 79987 }], feeAmount: 330, feeInvoiceId: id, feeDecision: "PENDING" });
    let b = await balanceOf(id);
    expect(b.outstanding).toBe(330);
    expect(b.pendingAdjust).toBe(330);
    expect(b.payStatus).toBe("PARTIAL");
    const adj = await prisma.paymentAdjustment.findFirstOrThrow({ where: { invoiceId: id } });
    await pay.decideAdjustment(adj.id, "APPROVED");
    b = await balanceOf(id);
    expect(b.payStatus).toBe("PAID");
  });
  it("ケース5：複数請求書の合算入金", async () => {
    const a = await newIssued();
    const b2 = await newIssued();
    await pay.registerPayment({ paymentDate: "2026-12-25", amount: 160634, method: "BANK", notes: "", allocations: [{ invoiceId: a, amount: 80317 }, { invoiceId: b2, amount: 80317 }] });
    expect((await balanceOf(a)).payStatus).toBe("PAID");
    expect((await balanceOf(b2)).payStatus).toBe("PAID");
  });
  it("ケース6：過入金は未充当残高として別管理（請求書は入金済み）", async () => {
    const id = await newIssued();
    const pid = await pay.registerPayment({ paymentDate: "2026-12-25", amount: 90000, method: "BANK", notes: "", customerId, allocations: [{ invoiceId: id, amount: 80317 }] });
    expect((await balanceOf(id)).payStatus).toBe("PAID");
    const p = (await q.paymentsWithUnapplied({ id: pid }))[0];
    expect(p.unapplied).toBe(9683);
    await expect(pay.registerPayment({ paymentDate: "2026-12-25", amount: 90000, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 1 }] })).rejects.toThrow(/未入金残高/);
    await pay.refundPayment(pid, 9683, "2026-12-28", "返金");
    expect((await q.paymentsWithUnapplied({ id: pid }))[0].unapplied).toBe(0);
  });
  it("ケース7：入金取消と再登録（履歴は残る）", async () => {
    const id = await newIssued();
    const pid = await pay.registerPayment({ paymentDate: "2026-12-25", amount: 80317, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 80317 }] });
    await pay.cancelPayment(pid, "誤登録");
    expect((await balanceOf(id)).payStatus).toBe("UNPAID");
    expect(await prisma.payment.findUnique({ where: { id: pid } })).toMatchObject({ status: "CANCELLED" });
    expect(await prisma.auditLog.count({ where: { entity: "Payment", entityId: String(pid), action: "CANCEL" } })).toBe(1);
    await pay.registerPayment({ paymentDate: "2026-12-26", amount: 80317, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 80317 }] });
    expect((await balanceOf(id)).payStatus).toBe("PAID");
  });
  it("入金のある請求書は取消できない", async () => {
    const id = await newIssued();
    await pay.registerPayment({ paymentDate: "2026-12-25", amount: 1000, method: "BANK", notes: "", allocations: [{ invoiceId: id, amount: 1000 }] });
    await expect(inv.cancelInvoice(id, "x")).rejects.toThrow(/入金が登録/);
  });
});

describe("日報と請求書", () => {
  it("0.5人工の日報 → 請求書生成 → 二重請求防止 → 取消で未請求に戻る", async () => {
    const ids = await wl.createWorkLogs({ workDates: ["2026-11-01", "2026-11-02"], customerId, newSiteName: "A現場", description: "配管", manDays: "0.5", unitPrice: 18000, taxCategory: "T10", transport: 500 } as never);
    expect(ids).toHaveLength(2);
    const draftA = await wl.draftFromWorkLogs(customerId, ids, { issueDate: "2026-11-30" });
    const draft = await prisma.invoice.findUniqueOrThrow({ where: { id: draftA } });
    expect(draft.subtotal).toBe(19000);
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: ids[0] } })).billingStatus).toBe("IN_DRAFT");
    // 同じ日報で別の下書き → 警告対象
    const draftB = await wl.draftFromWorkLogs(customerId, ids, { issueDate: "2026-11-30" });
    expect((await inv.sharedDraftWarnings(draftB)).length).toBe(2);
    await inv.issueInvoice(draftA);
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: ids[0] } })).billingStatus).toBe("BILLED");
    // 発行時の再確認で二重請求を止める
    await expect(inv.issueInvoice(draftB)).rejects.toThrow(/請求済み/);
    // DB制約でも止まる
    const link = await prisma.invoiceWorkLog.findFirstOrThrow({ where: { invoiceId: draftB } });
    await expect(prisma.invoiceWorkLog.update({ where: { id: link.id }, data: { billedWorkLogId: link.workLogId } })).rejects.toThrow();
    // 請求済み日報は確認なしでは変更・削除できない
    await expect(wl.updateWorkLog(ids[0], { workDates: ["2026-11-01"], customerId, description: "配管", manDays: "1", unitPrice: 18000, taxCategory: "T10" } as never)).rejects.toThrow(/理由/);
    await expect(wl.deleteWorkLog(ids[0], "x")).rejects.toThrow();
    await inv.cancelInvoice(draftA, "テスト取消");
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: ids[0] } })).billingStatus).toBe("IN_DRAFT"); // draftB にまだ紐付いている
    await inv.cancelInvoice(draftB, "下書き破棄");
    expect((await prisma.workLog.findUniqueOrThrow({ where: { id: ids[0] } })).billingStatus).toBe("UNBILLED");
  });
  it("月末一括：取引先別に集計して下書きだけを作る（自動発行しない）", async () => {
    await wl.createWorkLogs({ workDates: ["2026-12-03"], customerId, newSiteName: "B現場", description: "設備", manDays: "1", unitPrice: 20000, taxCategory: "T10" } as never);
    const prev = await wl.bulkPreview(2026, 12, "CLOSING");
    expect(prev).toHaveLength(1);
    expect(prev[0].subtotal).toBe(20000);
    expect(prev[0].total).toBe(22000);
    expect(prev[0].dueDate).toBe("2027-01-31");
    const created = await wl.bulkCreateDrafts(2026, 12, [customerId], "CLOSING", "2026-12-31");
    expect(created).toHaveLength(1);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: created[0].invoiceId } })).status).toBe("DRAFT");
  });
});

describe("銀行CSV取込と照合", () => {
  it("Shift-JIS CSV を取込み、重複を検出し、照合候補を出す（自動で入金済みにしない）", async () => {
    const id = await inv.saveDraft(null, baseInput(sample, { issueDate: "2026-11-30" }));
    await inv.issueInvoice(id);
    const number = (await prisma.invoice.findUniqueOrThrow({ where: { id } })).invoiceNumber!;
    const csv = ["日付,摘要,摘要内容,支払い金額,預かり金額,差引残高,メモ,未資金化区分,入払区分", `2026/12/25,振込,ｼﾛﾓﾄｾﾂﾋﾞ(ｶ,,79987,5000000,,,入金`].join("\r\n");
    const buf = iconv.encode(csv, "cp932");
    const token = await bank.stageCsv(buf, "meisai.csv");
    const p = await bank.previewImport(token, {});
    expect(p.encoding).toBe("SHIFT_JIS");
    expect(p.rows[0].deposit).toBe(79987);
    await bank.commitImport(token, "meisai.csv", { mapping: p.mapping, hasHeader: true, accountKey: "MUFG-1", rowIndexes: [1], templateName: "三菱UFJ" });
    expect(fs.existsSync(path.join(root, "銀行明細", "2026年", "12月"))).toBe(true);
    // 同じファイルを再取込 → 重複として検出
    const token2 = await bank.stageCsv(buf, "meisai.csv");
    const p2 = await bank.previewImport(token2, { accountKey: "MUFG-1" });
    expect(p2.rows[0].duplicate).toBe(true);
    expect(p2.fileSeenBefore).toBe(true);
    const tx = await prisma.bankTransaction.findFirstOrThrow();
    const [c] = await bank.candidatesFor([tx.id]);
    const fee = c.candidates.find((x) => x.invoiceIds.includes(id));
    expect(fee?.kind).toBe("FEE_DEDUCTED");
    expect((await balanceOf(id)).payStatus).toBe("UNPAID"); // 候補表示だけでは入金にならない
    await pay.registerPayment({ paymentDate: tx.txDate, amount: 79987, method: "BANK", notes: "", bankTransactionId: tx.id, allocations: [{ invoiceId: id, amount: 79987 }], feeAmount: 330, feeInvoiceId: id, feeDecision: "APPROVED" });
    expect((await balanceOf(id)).payStatus).toBe("PAID");
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } })).status).toBe("MATCHED");
    void number;
  });
});

describe("バックアップと復元", () => {
  it("ZIPバックアップを作成し、検証してから復元できる", async () => {
    const b = await backup.createBackup("MANUAL");
    expect(fs.existsSync(b.path)).toBe(true);
    const list = await backup.listBackups();
    const info = await backup.inspectBackup(list[0].name);
    expect(info.integrity.ok).toBe(true);
    expect(info.shaOk).toBe(true);
    const before = await prisma.invoice.count();
    await prisma.customer.create({ data: { code: "TMP", name: "復元で消える取引先" } });
    const r = await backup.restoreBackup(list[0].name);
    expect(fs.existsSync(r.preBackup)).toBe(true);
    expect(await prisma.customer.findUnique({ where: { code: "TMP" } })).toBeNull();
    expect(await prisma.invoice.count()).toBe(before);
  });
  it("世代整理：直近7日・4週・月次を残し、手動バックアップは消さない", () => {
    const items = [];
    for (let i = 0; i < 120; i++) {
      const d = new Date(Date.UTC(2026, 10, 30 - i));
      const ds = d.toISOString().slice(0, 10);
      items.push({ name: `ATF_backup_${ds.replace(/-/g, "")}_120000_AUTO.zip`, date: ds, kind: "AUTO" });
    }
    items.push({ name: "ATF_backup_20260101_120000_MANUAL.zip", date: "2026-01-01", kind: "MANUAL" });
    const keep = backup.selectKeep(items, "2026-11-30", { daily: 7, weekly: 4, monthly: 12 });
    expect(keep.has("ATF_backup_20260101_120000_MANUAL.zip")).toBe(true);
    const autos = [...keep].filter((k) => k.includes("AUTO"));
    expect(autos.length).toBeGreaterThanOrEqual(7);
    expect(autos.length).toBeLessThanOrEqual(7 + 4 + 12);
  });
});

describe("期限超過判定", () => {
  it("支払期限と未入金残高から自動判定", async () => {
    const id = await inv.saveDraft(null, baseInput(sample, { dueDate: "2026-10-31" }));
    await inv.issueInvoice(id);
    const rows = await q.listInvoices({ id }, "2026-12-15");
    expect(rows[0].bal.overdue).toBe(true);
    expect(rows[0].bal.agingBucket).toBe("D31_60");
    void todayJST;
  });
});
