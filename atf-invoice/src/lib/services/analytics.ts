// 売上分析・ダッシュボード用の集計。請求日基準・作業日基準・入金日基準を分けて出す。
// 「請求額」は会計上の売上や利益と同じではない（原価・支出の情報がないため利益は出さない）。
import { prisma } from "../db";
import { addMonths, monthEnd, monthStart, parts, todayJST, addDays } from "../dates";
import { listInvoices, listWorkLogs, sumInvoices, sumWorkLogs, receivedBetween, expectedBetween, type InvoiceRow } from "./queries";

export interface MonthPoint {
  ym: string;
  label: string;
  billed: number; // 請求日基準（税込 or 税抜）
  received: number; // 入金日基準（実入金・返金控除）
  work: number; // 作業日基準（日報の税抜金額）
  outstandingEnd: number; // 月末時点の未入金残高
  target: number | null;
}

export async function monthlySeries(startYm: [number, number], months: number, opts: { taxExcl?: boolean; customerId?: number } = {}): Promise<MonthPoint[]> {
  const [sy, sm] = startYm;
  const [ey, em] = addMonths(sy, sm, months - 1);
  const start = monthStart(sy, sm);
  const end = monthEnd(ey, em);
  const cust = opts.customerId ? { customerId: opts.customerId } : {};
  const invs = await listInvoices({ status: { in: ["ISSUED", "ISSUING"] }, ...cust });
  const pays = await prisma.payment.findMany({ where: { status: "ACTIVE", paymentDate: { gte: start, lte: end }, ...cust }, select: { paymentDate: true, amount: true, kind: true } });
  const logs = await listWorkLogs({ workDate: { gte: start, lte: end }, ...cust });
  const targets = await prisma.salesTarget.findMany({ where: { year: { gte: sy, lte: ey }, month: { gt: 0 } } });
  const allAllocs = await prisma.paymentAllocation.findMany({ where: { status: "ACTIVE", invoice: { status: { in: ["ISSUED", "ISSUING"] }, ...cust } }, include: { payment: { select: { paymentDate: true } } } });
  const adjs = await prisma.paymentAdjustment.findMany({ where: { status: "APPROVED", invoice: { status: { in: ["ISSUED", "ISSUING"] }, ...cust } } });
  const out: MonthPoint[] = [];
  for (let i = 0; i < months; i++) {
    const [y, m] = addMonths(sy, sm, i);
    const ms = monthStart(y, m);
    const me = monthEnd(y, m);
    const inMonth = invs.filter((v) => v.issueDate >= ms && v.issueDate <= me);
    const billed = inMonth.reduce((s, v) => s + (opts.taxExcl ? v.total - v.taxTotal : v.total), 0);
    const received = pays.filter((p) => p.paymentDate >= ms && p.paymentDate <= me).reduce((s, p) => s + (p.kind === "REFUND" ? -p.amount : p.amount), 0);
    const work = logs.filter((l) => l.workDate >= ms && l.workDate <= me).reduce((s, l) => s + l.total, 0);
    const issuedTotal = invs.filter((v) => v.issueDate <= me).reduce((s, v) => s + v.total, 0);
    const paidTotal = allAllocs.filter((a) => a.payment.paymentDate <= me).reduce((s, a) => s + a.amount, 0);
    const adjTotal = adjs.filter((a) => a.decidedAt && todayJST(a.decidedAt) <= me).reduce((s, a) => s + a.amount, 0);
    const t = targets.find((x) => x.year === y && x.month === m);
    out.push({ ym: `${y}-${String(m).padStart(2, "0")}`, label: `${m}月`, billed, received, work, outstandingEnd: Math.max(0, issuedTotal - paidTotal - adjTotal), target: t?.amount ?? null });
  }
  return out;
}

export function groupBy<T>(rows: T[], key: (r: T) => string, val: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + val(r));
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

/** 現場別の請求額（明細の現場名で集計。税抜） */
export async function siteBilled(start: string, end: string, customerId?: number) {
  const items = await prisma.invoiceItem.findMany({
    where: { invoice: { status: { in: ["ISSUED", "ISSUING"] }, issueDate: { gte: start, lte: end }, ...(customerId ? { customerId } : {}) } },
    select: { siteName: true, amount: true },
  });
  return groupBy(items, (i) => i.siteName || "（現場名なし）", (i) => i.amount);
}

export async function periodSummary(start: string, end: string, opts: { customerId?: number; today?: string } = {}) {
  const today = opts.today ?? todayJST();
  const cust = opts.customerId ? { customerId: opts.customerId } : {};
  const invs = await listInvoices({ status: { in: ["ISSUED", "ISSUING"] }, issueDate: { gte: start, lte: end }, ...cust }, today);
  const t = sumInvoices(invs);
  const logs = await listWorkLogs({ workDate: { gte: start, lte: end }, ...cust });
  const w = sumWorkLogs(logs);
  const received = await receivedBetween(start, end, opts.customerId);
  return {
    invoices: invs,
    totals: t,
    work: w,
    received,
    /** 入金率＝同じ請求対象期間の請求額に対する、その請求書への入金充当額（当月の実入金額とは別） */
    collectionRate: t.billed ? t.paid / t.billed : null,
    byCustomer: groupBy(invs, (i) => i.customer.name, (i) => i.total),
    avgUnitPrice: w.manDaysX1000 ? Math.round((logs.reduce((s, l) => s + l.labor, 0) * 1000) / w.manDaysX1000) : null,
    perWorkDay: w.workDays ? Math.round(t.billedTaxExcl / w.workDays) : null,
  };
}

export async function dashboardData(year: number, month: number, customerId?: number) {
  const today = todayJST();
  const ms = monthStart(year, month);
  const me = monthEnd(year, month);
  const cust = customerId ? { customerId } : {};
  const all = await listInvoices({ status: { in: ["ISSUED", "ISSUING"] }, ...cust }, today);
  const month_ = all.filter((i) => i.issueDate >= ms && i.issueDate <= me);
  const mt = sumInvoices(month_);
  const allT = sumInvoices(all);
  const ys = monthStart(year, 1);
  const ye = monthEnd(year, 12);
  const yt = sumInvoices(all.filter((i) => i.issueDate >= ys && i.issueDate <= ye));
  const unbilled = await listWorkLogs({ billingStatus: "UNBILLED", ...cust });
  const monthLogs = await listWorkLogs({ workDate: { gte: ms, lte: me }, ...cust });
  const wl = sumWorkLogs(monthLogs);
  const [ny, nm] = addMonths(year, month, 1);
  return {
    today,
    monthBilled: mt.billed,
    monthCount: mt.count,
    monthReceived: await receivedBetween(ms, me, customerId),
    monthOutstanding: mt.outstanding,
    outstandingAll: allT.outstanding,
    overdueAll: allT.overdue,
    unbilledCount: unbilled.length,
    unbilledAmount: unbilled.reduce((s, w) => s + w.total, 0),
    expectedThisMonth: expectedBetween(all, today > ms ? today : ms, me),
    expectedNextMonth: expectedBetween(all, monthStart(ny, nm), monthEnd(ny, nm)),
    expected30: expectedBetween(all, today, addDays(today, 30)),
    yearBilled: yt.billed,
    yearReceived: await receivedBetween(ys, ye, customerId),
    collectionRate: yt.billed ? yt.paid / yt.billed : null,
    workDays: wl.workDays,
    manDaysX1000: wl.manDaysX1000,
    all,
  };
}

export function rowsByCustomerOutstanding(rows: InvoiceRow[]) {
  return groupBy(rows.filter((r) => r.bal.outstanding > 0), (r) => r.customer.name, (r) => r.bal.outstanding);
}

export function ymOf(s: string): [number, number] {
  const [y, m] = parts(s);
  return [y, m];
}
