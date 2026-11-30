// 帳票（CSV / PDF）。期間・取引先・現場で絞り込める。
import { prisma } from "../db";
import { formatQuantity } from "../money";
import { PAY_STATUS_LABEL } from "../payment-status";
import { listInvoices, listWorkLogs, paymentsWithUnapplied } from "./queries";
import { monthlySeries } from "./analytics";
import { parts } from "../dates";
import { expenseLabel } from "../worklog-calc";
import { MATCH_LABEL } from "../bank-csv";

export interface ReportData {
  title: string;
  header: string[];
  rows: (string | number)[][];
  numericCols: number[];
  folder: string; // 保存先（ルート配下）
}

export const REPORT_TYPES: Record<string, string> = {
  invoices: "請求書一覧（月間・年間）",
  payments: "入金管理表",
  unpaid: "未入金一覧",
  customerInvoices: "取引先別請求履歴",
  customerPayments: "取引先別入金履歴",
  sites: "現場別売上一覧",
  worklogs: "日報一覧",
  mandays: "人工集計表",
  annual: "年間売上集計表",
  bank: "銀行明細照合結果",
};

export interface ReportFilter {
  start: string;
  end: string;
  customerId?: number;
  siteId?: number;
}

const ISSUE_LABEL: Record<string, string> = { DRAFT: "下書き", ISSUING: "発行処理中", ISSUED: "発行済み", CANCELLED: "取消" };

export async function buildReport(type: string, f: ReportFilter): Promise<ReportData> {
  const cust = f.customerId ? { customerId: f.customerId } : {};
  const range = `${f.start}〜${f.end}`;
  switch (type) {
    case "invoices":
    case "customerInvoices": {
      const rows = await listInvoices({ issueDate: { gte: f.start, lte: f.end }, status: { not: "DRAFT" }, ...cust });
      return {
        title: type === "invoices" ? `請求書一覧 ${range}` : `取引先別請求履歴 ${range}`,
        header: ["請求日", "請求書番号", "版", "取引先", "件名", "税抜", "消費税", "税込請求額", "支払期限", "発行状況", "送付状況", "入金額", "未入金残高", "入金状況"],
        rows: rows
          .sort((a, b) => (type === "customerInvoices" ? a.customer.name.localeCompare(b.customer.name, "ja") : 0) || a.issueDate.localeCompare(b.issueDate))
          .map((r) => [r.issueDate, r.invoiceNumber ?? "", r.version, r.customer.name, r.subject, r.total - r.taxTotal, r.taxTotal, r.total, r.dueDate ?? "", ISSUE_LABEL[r.status], r.sendStatus === "SENT" ? "送付済み" : "未送付", r.bal.paid, r.bal.outstanding, r.status === "CANCELLED" ? "取消" : PAY_STATUS_LABEL[r.bal.payStatus] + (r.bal.overdue ? "・期限超過" : "")]),
        numericCols: [5, 6, 7, 11, 12],
        folder: "売上集計",
      };
    }
    case "payments":
    case "customerPayments": {
      const pays = await paymentsWithUnapplied({ paymentDate: { gte: f.start, lte: f.end }, ...cust });
      return {
        title: type === "payments" ? `入金管理表 ${range}` : `取引先別入金履歴 ${range}`,
        header: ["入金日", "取引先", "入金額", "方法", "充当先（請求書番号:金額）", "未充当残高", "状態", "備考"],
        rows: pays
          .sort((a, b) => (type === "customerPayments" ? (a.customer?.name ?? "").localeCompare(b.customer?.name ?? "", "ja") : 0) || a.paymentDate.localeCompare(b.paymentDate))
          .map((p) => [p.paymentDate, p.customer?.name ?? "", p.amount, { BANK: "銀行振込", CASH: "現金", OTHER: "その他" }[p.method] ?? p.method, p.allocations.filter((a) => a.status === "ACTIVE").map((a) => `${a.invoice.invoiceNumber}:${a.amount}`).join(" / "), p.unapplied, p.status === "ACTIVE" ? "有効" : "取消", p.notes]),
        numericCols: [2, 5],
        folder: "入金管理表",
      };
    }
    case "unpaid": {
      const rows = (await listInvoices({ status: { in: ["ISSUED", "ISSUING"] }, ...cust })).filter((r) => r.bal.outstanding > 0);
      return {
        title: `未入金一覧（${f.end}時点の登録内容）`,
        header: ["取引先", "請求日", "請求書番号", "請求額", "入金済み", "未入金残高", "支払期限", "経過日数", "状況"],
        rows: rows.map((r) => [r.customer.name, r.issueDate, r.invoiceNumber ?? "", r.total, r.bal.paid, r.bal.outstanding, r.dueDate ?? "", r.bal.overdueDays, r.bal.overdue ? "期限超過" : "期限前"]),
        numericCols: [3, 4, 5, 7],
        folder: "入金管理表",
      };
    }
    case "sites": {
      const logs = await listWorkLogs({ workDate: { gte: f.start, lte: f.end }, ...cust, ...(f.siteId ? { siteId: f.siteId } : {}) });
      const map = new Map<string, { customer: string; days: Set<string>; md: number; labor: number; exp: number; billed: number; unbilled: number }>();
      for (const l of logs) {
        const k = `${l.customer.name}|${l.site?.name ?? "（現場なし）"}`;
        const cur = map.get(k) ?? { customer: l.customer.name, days: new Set(), md: 0, labor: 0, exp: 0, billed: 0, unbilled: 0 };
        cur.days.add(l.workDate);
        cur.md += l.manDaysX1000;
        cur.labor += l.labor;
        cur.exp += l.expenseSum;
        if (l.billingStatus === "BILLED") cur.billed += l.total;
        else cur.unbilled += l.total;
        map.set(k, cur);
      }
      return {
        title: `現場別売上一覧（作業日基準・税抜） ${range}`,
        header: ["取引先", "現場", "稼働日数", "人工数", "人工売上", "経費", "合計", "請求済み", "未請求"],
        rows: [...map.entries()].map(([k, v]) => [v.customer, k.split("|")[1], v.days.size, formatQuantity(v.md), v.labor, v.exp, v.labor + v.exp, v.billed, v.unbilled]),
        numericCols: [2, 4, 5, 6, 7, 8],
        folder: "売上集計",
      };
    }
    case "worklogs": {
      const logs = await listWorkLogs({ workDate: { gte: f.start, lte: f.end }, ...cust, ...(f.siteId ? { siteId: f.siteId } : {}) });
      return {
        title: `日報一覧 ${range}`,
        header: ["作業日", "取引先", "現場", "作業内容", "人工数", "人工単価", "人工金額", "経費", "経費内訳", "合計（税抜）", "請求状況"],
        rows: logs
          .sort((a, b) => a.workDate.localeCompare(b.workDate))
          .map((l) => [l.workDate, l.customer.name, l.site?.name ?? "", l.description, formatQuantity(l.manDaysX1000), l.unitPrice, l.labor, l.expenseSum, l.expenses.map((e) => `${e.label || expenseLabel(e.kind)}:${e.amount}`).join(" "), l.total, { UNBILLED: "未請求", IN_DRAFT: "請求書作成中", BILLED: "請求済み" }[l.billingStatus] ?? ""]),
        numericCols: [5, 6, 7, 9],
        folder: "売上集計",
      };
    }
    case "mandays": {
      const logs = await listWorkLogs({ workDate: { gte: f.start, lte: f.end }, ...cust });
      const map = new Map<string, { md: number; days: Set<string>; labor: number }>();
      for (const l of logs) {
        const k = `${l.workDate.slice(0, 7)}|${l.customer.name}`;
        const cur = map.get(k) ?? { md: 0, days: new Set(), labor: 0 };
        cur.md += l.manDaysX1000;
        if (l.manDaysX1000) cur.days.add(l.workDate);
        cur.labor += l.labor;
        map.set(k, cur);
      }
      return {
        title: `人工集計表 ${range}`,
        header: ["年月", "取引先", "稼働日数", "人工数", "人工売上（税抜）", "平均人工単価"],
        rows: [...map.entries()].sort().map(([k, v]) => [k.split("|")[0], k.split("|")[1], v.days.size, formatQuantity(v.md), v.labor, v.md ? Math.round((v.labor * 1000) / v.md) : 0]),
        numericCols: [2, 4, 5],
        folder: "売上集計",
      };
    }
    case "annual": {
      const [y, m] = parts(f.start);
      const series = await monthlySeries([y, m], 12, { customerId: f.customerId });
      return {
        title: `年間売上集計表 ${range}`,
        header: ["年月", "請求額（請求日基準・税込）", "入金額（入金日基準）", "作業金額（作業日基準・税抜）", "月末未入金残高", "目標"],
        rows: series.map((s) => [s.ym, s.billed, s.received, s.work, s.outstandingEnd, s.target ?? ""]),
        numericCols: [1, 2, 3, 4, 5],
        folder: "売上集計",
      };
    }
    case "bank": {
      const txs = await prisma.bankTransaction.findMany({
        where: { txDate: { gte: f.start, lte: f.end } },
        include: { payments: { where: { status: "ACTIVE" }, include: { allocations: { where: { status: "ACTIVE" }, include: { invoice: { select: { invoiceNumber: true } } } } } } },
        orderBy: { txDate: "asc" },
      });
      const st: Record<string, string> = { UNMATCHED: "未照合", PARTIAL: "一部照合", MATCHED: "照合済み", IGNORED: "対象外" };
      return {
        title: `銀行明細照合結果 ${range}`,
        header: ["取引日", "振込人名", "摘要", "入金額", "出金額", "照合状況", "充当先"],
        rows: txs.map((t) => [t.txDate, t.payerName, t.description, t.deposit, t.withdrawal, st[t.status] ?? t.status, t.payments.flatMap((p) => p.allocations.map((a) => `${a.invoice.invoiceNumber}:${a.amount}`)).join(" / ")]),
        numericCols: [3, 4],
        folder: "入金管理表",
      };
    }
  }
  void MATCH_LABEL;
  throw new Error("帳票の種類が正しくありません");
}
