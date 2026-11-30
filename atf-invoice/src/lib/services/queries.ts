// 集計の共通処理。ダッシュボード・一覧・帳票はすべてここを通して金額を求める（画面ごとに結果がずれないように）。
import type { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { invoiceBalance, type InvoiceBalance } from "../payment-status";
import { todayJST } from "../dates";
import { laborAmount, expenseTotal, workLogTotal } from "../worklog-calc";

export const invoiceInclude = {
  customer: { select: { id: true, name: true, code: true } },
  allocations: { select: { amount: true, status: true, paymentId: true, payment: { select: { paymentDate: true, status: true } } } },
  adjustments: { select: { id: true, amount: true, status: true, type: true } },
  deliveries: { where: { cancelledAt: null }, select: { sentDate: true, method: true, version: true }, orderBy: { sentDate: "desc" as const } },
} satisfies Prisma.InvoiceInclude;

export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }> & {
  bal: InvoiceBalance;
  lastPaymentDate: string | null;
};

export async function listInvoices(where: Prisma.InvoiceWhereInput = {}, today = todayJST()): Promise<InvoiceRow[]> {
  const rows = await prisma.invoice.findMany({
    where: { deletedAt: null, ...where },
    include: invoiceInclude,
    orderBy: [{ issueDate: "desc" }, { id: "desc" }],
  });
  return rows.map((r) => withBalance(r, today));
}

export function withBalance<T extends Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>>(r: T, today = todayJST()): T & { bal: InvoiceBalance; lastPaymentDate: string | null } {
  const bal = invoiceBalance({ total: r.total, status: r.status, dueDate: r.dueDate, allocations: r.allocations, adjustments: r.adjustments }, today);
  const dates = r.allocations.filter((a) => a.status === "ACTIVE").map((a) => a.payment.paymentDate).sort();
  return { ...r, bal, lastPaymentDate: dates.at(-1) ?? null };
}

/** 発行済み（発行処理中を含む）の請求書だけ（請求額として数える対象） */
export const ISSUED_WHERE: Prisma.InvoiceWhereInput = { status: { in: ["ISSUED", "ISSUING"] } };

export interface Totals {
  billed: number;
  billedTaxExcl: number;
  count: number;
  paid: number;
  outstanding: number;
  overdue: number;
  partialOutstanding: number;
}

export function sumInvoices(rows: InvoiceRow[]): Totals {
  const t: Totals = { billed: 0, billedTaxExcl: 0, count: 0, paid: 0, outstanding: 0, overdue: 0, partialOutstanding: 0 };
  for (const r of rows) {
    if (r.status !== "ISSUED" && r.status !== "ISSUING") continue;
    t.billed += r.total;
    t.billedTaxExcl += r.total - r.taxTotal;
    t.count += 1;
    t.paid += r.bal.paid;
    if (r.bal.outstanding > 0) t.outstanding += r.bal.outstanding;
    if (r.bal.overdue) t.overdue += r.bal.outstanding;
    if (r.bal.payStatus === "PARTIAL") t.partialOutstanding += r.bal.outstanding;
  }
  return t;
}

/** 入金日基準の実入金額（返金を差し引く）。期間内に実際に受け取った金額。 */
export async function receivedBetween(start: string, end: string, customerId?: number) {
  const pays = await prisma.payment.findMany({
    where: { status: "ACTIVE", paymentDate: { gte: start, lte: end }, ...(customerId ? { customerId } : {}) },
    select: { amount: true, kind: true },
  });
  return pays.reduce((s, p) => s + (p.kind === "REFUND" ? -p.amount : p.amount), 0);
}

/** 入金の未充当残高 = 入金額 − 有効な充当額 − 返金額 */
export async function paymentsWithUnapplied(where: Prisma.PaymentWhereInput = {}) {
  const pays = await prisma.payment.findMany({
    where: { kind: "RECEIPT", ...where },
    include: { allocations: { include: { invoice: { select: { id: true, invoiceNumber: true, billToName: true } } } }, customer: { select: { id: true, name: true } } },
    orderBy: [{ paymentDate: "desc" }, { id: "desc" }],
  });
  const refunds = await prisma.payment.findMany({ where: { kind: "REFUND", status: "ACTIVE", refundOfId: { in: pays.map((p) => p.id) } } });
  return pays.map((p) => {
    const allocated = p.allocations.filter((a) => a.status === "ACTIVE").reduce((s, a) => s + a.amount, 0);
    const refunded = refunds.filter((r) => r.refundOfId === p.id).reduce((s, r) => s + r.amount, 0);
    return { ...p, allocated, refunded, unapplied: p.status === "ACTIVE" ? p.amount - allocated - refunded : 0 };
  });
}

export const workLogInclude = {
  customer: { select: { id: true, name: true } },
  site: { select: { id: true, name: true } },
  expenses: true,
  invoiceLinks: { include: { invoice: { select: { id: true, invoiceNumber: true, status: true } } } },
} satisfies Prisma.WorkLogInclude;

export async function listWorkLogs(where: Prisma.WorkLogWhereInput = {}) {
  const rows = await prisma.workLog.findMany({ where: { deletedAt: null, ...where }, include: workLogInclude, orderBy: [{ workDate: "desc" }, { id: "desc" }] });
  return rows.map((w) => ({ ...w, labor: laborAmount(w), expenseSum: expenseTotal(w), total: workLogTotal(w) }));
}
export type WorkLogRow = Awaited<ReturnType<typeof listWorkLogs>>[number];

export function sumWorkLogs(rows: WorkLogRow[]) {
  const days = new Set(rows.filter((r) => r.manDaysX1000 > 0).map((r) => r.workDate));
  const byKind = (k: string) => rows.reduce((s, r) => s + r.expenses.filter((e) => e.kind === k).reduce((a, e) => a + e.amount, 0), 0);
  return {
    count: rows.length,
    manDaysX1000: rows.reduce((s, r) => s + r.manDaysX1000, 0),
    workDays: days.size,
    labor: rows.reduce((s, r) => s + r.labor, 0),
    expense: rows.reduce((s, r) => s + r.expenseSum, 0),
    transport: byKind("TRANSPORT") + byKind("HIGHWAY") + byKind("PARKING"),
    material: byKind("MATERIAL"),
    other: byKind("OTHER"),
    total: rows.reduce((s, r) => s + r.total, 0),
  };
}

/** 入金予定：未入金残高のある請求書を支払期限で振り分ける。期限超過分は「将来の確定入金」に含めない。 */
export function expectedBetween(rows: InvoiceRow[], start: string, end: string): number {
  return rows
    .filter((r) => (r.status === "ISSUED" || r.status === "ISSUING") && r.bal.outstanding > 0 && r.dueDate && r.dueDate >= start && r.dueDate <= end)
    .reduce((s, r) => s + r.bal.outstanding, 0);
}
