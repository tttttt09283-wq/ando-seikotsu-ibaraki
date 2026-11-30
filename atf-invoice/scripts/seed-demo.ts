// デモデータの登録（デモ用データベースにだけ登録する。実データのデータベースには登録しない）
// 使い方：ATF_DEMO=1 DATABASE_URL=file:../data/demo.db npx tsx scripts/seed-demo.ts
import path from "node:path";
import os from "node:os";

async function main() {
  if (process.env.ATF_DEMO !== "1" || !/demo/i.test(process.env.DATABASE_URL ?? "")) {
    console.error("デモデータはデモ用データベース（ファイル名に demo を含む）にだけ登録できます。中止しました。");
    process.exit(1);
  }
  const { prisma } = await import("../src/lib/db");
  const wl = await import("../src/lib/services/worklogs");
  const inv = await import("../src/lib/services/invoices");
  const pay = await import("../src/lib/services/payments");
  const { closeBrowser } = await import("../src/lib/services/pdf");
  const { todayJST, addMonths, parts, monthEnd, ymd, isBankHoliday } = await import("../src/lib/dates");
  if ((await prisma.invoice.count()) > 0) {
    console.log("すでにデータがあります。デモデータは登録しませんでした。");
    return;
  }
  await prisma.companySettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      companyName: "デモ設備サービス（架空）",
      tradeName: "デモ設備サービス",
      representative: "見本 太郎",
      issuerName: "見本 太郎",
      postalCode: "000-0000",
      address: "（デモ）大阪府どこか市1-2-3",
      phone: "00-0000-0000",
      pdfRootDir: path.join(os.homedir(), "ATFサービス_業務管理_デモ"),
      defaultNotes: "お振込手数料は貴社にてご負担くださいますようお願い申し上げます。",
      setupCompleted: true,
      setupStep: 10,
    },
  });
  const { ensureDefaults } = await import("../src/lib/services/settings");
  await ensureDefaults();
  await prisma.bankAccount.create({ data: { bankName: "デモ銀行", branchName: "見本支店", branchCode: "000", accountNumber: "0000000", accountHolder: "ﾃﾞﾓｾﾂﾋﾞｻｰﾋﾞｽ", isDefault: true } });
  const base = { honorific: "御中", holidayAdjust: "NONE", defaultTaxRate: 10, transferFeeBearer: "CUSTOMER", sendMethod: "LINE", aliases: "" };
  const c1 = await wl.saveCustomer(null, { ...base, name: "見本建設（デモ）", nameKana: "ミホンケンセツ", payerName: "ﾐﾎﾝｹﾝｾﾂ(ｶ", closingDay: 31, payMonths: 1, payDay: 31 });
  const c2 = await wl.saveCustomer(null, { ...base, name: "サンプル工業（デモ）", nameKana: "サンプルコウギョウ", closingDay: 20, payMonths: 1, payDay: 20, holidayAdjust: "BEFORE", defaultUnitPrice: 20000 });
  const c3 = await wl.saveCustomer(null, { ...base, name: "テスト設備（デモ）", nameKana: "テストセツビ", closingDay: 31, payMonths: 2, payDay: 10, transferFeeBearer: "US" });
  const today = todayJST();
  const [ty, tm] = parts(today);
  const customers = [c1, c2, c3];
  for (let k = -4; k <= 0; k++) {
    const [y, m] = addMonths(ty, tm, k);
    for (const [i, cid] of customers.entries()) {
      const site = `デモ現場${String.fromCharCode(65 + i)}-${m}月`;
      const dates: string[] = [];
      for (let d = 1 + i; d <= 28; d += 3) {
        const ds = ymd(y, m, d);
        if (!isBankHoliday(ds) && ds <= today) dates.push(ds);
      }
      if (!dates.length) continue;
      await wl.createWorkLogs({ workDates: dates, customerId: cid, newSiteName: site, description: ["配管工事", "設備工事", "空調設置"][i], manDays: i === 1 ? "1.5" : "1", unitPrice: i === 1 ? 20000 : 18000, taxCategory: "T10", transport: 1015 } as never);
      if (k === 0) continue;
      const logs = await prisma.workLog.findMany({ where: { customerId: cid, billingStatus: "UNBILLED" } });
      const id = await wl.draftFromWorkLogs(cid, logs.map((l) => l.id), { issueDate: monthEnd(y, m) });
      await inv.issueInvoice(id);
      const iv = await prisma.invoice.findUniqueOrThrow({ where: { id } });
      if (k <= -2) await pay.registerPayment({ paymentDate: iv.dueDate ?? monthEnd(y, m), amount: i === 2 ? iv.total - 440 : iv.total, method: "BANK", notes: "デモ", allocations: [{ invoiceId: id, amount: i === 2 ? iv.total - 440 : iv.total }], feeAmount: i === 2 ? 440 : 0, feeInvoiceId: id, feeDecision: i === 2 ? "APPROVED" : "NONE" });
      else if (k === -1 && i === 0) await pay.registerPayment({ paymentDate: today, amount: 50000, method: "BANK", notes: "デモ（一部入金）", allocations: [{ invoiceId: id, amount: 50000 }] });
      console.log(`発行：${iv.invoiceNumber} ${iv.billToName} ${iv.total}円`);
    }
  }
  await closeBrowser();
  console.log("デモデータを登録しました。");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
