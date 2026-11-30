// 売上・請求書・入金・PL・資金繰り
import "server-only";
import { type Tx, UserError } from "../db";
import { audit } from "../audit";
import { mandayRevenue, x100, fromX100, type BillRate } from "@/lib/calc/labor";
import { calcInvoice } from "@/lib/calc/money";
import { makePL, sumPL, type PL } from "@/lib/calc/pl";
import { monthEnd, parts, calcDueDate, addMonths, todayJST } from "@/lib/calc/dates";

const N = (v: unknown) => Number(v ?? 0);
export const monthStartOf = (d: string) => `${d.slice(0, 7)}-01`;
export const monthEndOf = (d: string) => { const [y, m] = parts(d); return monthEnd(y, m); };

// ---------- 売上（請負） ----------
/** 請負の売上計上（分割・出来高・一括・追加・減額）。契約金額を超える重複計上を防ぐ */
export async function addLumpRevenue(tx: Tx, uid: string, d: { project_id: string; recognized_on: string; kind: string; description: string; amount: number }) {
  const [p] = await tx`select contract_type, contract_amount, name from projects where id = ${d.project_id}`;
  if (!p) throw new UserError("現場を選んでください");
  if (p.contract_type !== "lump" && !["additional", "reduction"].includes(d.kind)) throw new UserError("人工契約の現場の売上は、承認済みの日報から自動で計算します（追加・減額のみ登録できます）");
  if (d.kind === "reduction" && d.amount > 0) d.amount = -d.amount;
  if (d.kind !== "reduction" && d.amount <= 0) throw new UserError("金額は1円以上で入力してください");
  if (["lump_full", "lump_progress", "lump_installment"].includes(d.kind)) {
    const [s] = await tx`select coalesce(sum(amount),0)::bigint as s from revenue_entries where project_id = ${d.project_id} and kind in ('lump_full','lump_progress','lump_installment')`;
    if (N(s.s) + d.amount > N(p.contract_amount)) throw new UserError(`契約金額（${N(p.contract_amount).toLocaleString()}円）を超えます。すでに計上済み：${N(s.s).toLocaleString()}円`);
  }
  const [x] = await tx`insert into revenue_entries (project_id, recognized_on, kind, description, amount) values (${d.project_id}, ${d.recognized_on}, ${d.kind}, ${d.description}, ${d.amount}) returning id`;
  await audit(tx, uid, "CREATE", "revenue", x.id, { after: d });
  return x.id as string;
}

// ---------- 請求書 ----------
/** 取引先・対象月・現場から請求書の下書きを作る（人工は承認済み日報から自動取得、請負は未請求の売上計上から） */
export async function draftInvoice(tx: Tx, uid: string, clientId: string, month: string, projectIds: string[]) {
  if (!projectIds.length) throw new UserError("対象の現場を選んでください");
  const start = monthStartOf(month);
  const end = monthEndOf(month);
  const [client] = await tx`select * from clients where id = ${clientId}`;
  const items: { project_id: string; description: string; quantity: string; unit: string; unit_price: number; amount: number; tax_rate: number }[] = [];
  const reportLinks: string[] = [];
  const revenueLinks: string[] = [];
  for (const pid of projectIds) {
    const [p] = await tx`select * from projects where id = ${pid} and client_id = ${clientId}`;
    if (!p) throw new UserError("取引先と現場の組み合わせが正しくありません");
    const label = p.business_no ? `${p.business_no} ${p.name}` : p.name;
    if (p.contract_type === "manday") {
      const reps = await tx`select d.id, d.work_date::text, d.man_days::text, d.overtime_hours::text from daily_reports d
        where d.project_id = ${pid} and d.status = 'approved' and d.work_date between ${start} and ${end}
        and not exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id)
        and not exists (select 1 from invoice_source_links l join invoices i on i.id = l.invoice_id where l.daily_report_id = d.id and i.status = 'draft')`;
      if (!reps.length) continue;
      const rates = (await tx`select effective_from::text, bill_manday_rate, bill_overtime_rate from project_rate_history where project_id = ${pid}`).map((r) => ({ effective_from: r.effective_from, bill_manday_rate: N(r.bill_manday_rate), bill_overtime_rate: N(r.bill_overtime_rate) })) as BillRate[];
      if (!rates.length) throw new UserError(`現場「${p.name}」の請求人工単価が登録されていません`);
      const rev = mandayRevenue(reps.map((r) => ({ work_date: r.work_date, project_id: pid, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) })), rates);
      for (const l of rev.lines) items.push({ project_id: pid, description: `${label} ${l.kind === "manday" ? "人工" : "残業"}`, quantity: fromX100(l.qty_x100), unit: l.kind === "manday" ? "人工" : "時間", unit_price: l.unit, amount: l.amount, tax_rate: 10 });
      reportLinks.push(...reps.map((r) => r.id));
    }
    const revs = await tx`select id, kind, description, amount, tax_rate from revenue_entries where project_id = ${pid} and invoice_id is null and recognized_on <= ${end}
      and not exists (select 1 from invoice_source_links l join invoices i on i.id = l.invoice_id where l.revenue_entry_id = revenue_entries.id and i.status = 'draft') order by recognized_on`;
    for (const r of revs) {
      const label2 = { lump_full: "工事代金（一括）", lump_progress: "工事代金（出来高）", lump_installment: "工事代金（分割）", additional: "追加工事", reduction: "減額調整", manday: "人工", overtime: "残業" }[r.kind as string] ?? "";
      items.push({ project_id: pid, description: `${label} ${r.description || label2}`, quantity: "1", unit: "式", unit_price: N(r.amount), amount: N(r.amount), tax_rate: r.tax_rate });
      revenueLinks.push(r.id);
    }
  }
  if (!items.length) throw new UserError("請求できる明細がありません（承認済みの日報、または未請求の売上計上がありません）");
  const [s] = await tx`select tax_rounding from company_settings where id = 1`;
  const t = calcInvoice(items.map((i) => ({ quantityX1000: 1000, unitPrice: i.amount, taxCategory: i.tax_rate === 8 ? "T8" : i.tax_rate === 0 ? "EXEMPT" : "T10", isDiscount: i.amount < 0 })), { rounding: s.tax_rounding });
  const [inv] = await tx`insert into invoices (client_id, billing_month, issue_date, due_date, subject, subtotal, tax_total, total, breakdown)
    values (${clientId}, ${start}, ${end}, ${calcDueDate(end, { closingDay: client.closing_day, payMonths: client.pay_months, payDay: client.pay_day })}, ${`${parts(start)[1]}月分`}, ${t.subtotal - t.discountTotal}, ${t.taxTotal}, ${t.total}, ${tx.json(t.breakdown as never)}) returning id`;
  for (const [i, it] of items.entries()) await tx`insert into invoice_items (invoice_id, sort, project_id, description, quantity, unit, unit_price, amount, tax_rate) values (${inv.id}, ${i}, ${it.project_id}, ${it.description}, ${it.quantity}, ${it.unit}, ${it.unit_price}, ${it.amount}, ${it.tax_rate})`;
  for (const id of reportLinks) await tx`insert into invoice_source_links (invoice_id, daily_report_id) values (${inv.id}, ${id})`;
  for (const id of revenueLinks) await tx`insert into invoice_source_links (invoice_id, revenue_entry_id) values (${inv.id}, ${id})`;
  await audit(tx, uid, "CREATE", "invoice", inv.id, { after: { clientId, month, projectIds, total: t.total } });
  return inv.id as string;
}

/** 金額の調整（追加明細）。下書きのときだけ */
export async function addInvoiceAdjustment(tx: Tx, uid: string, invoiceId: string, description: string, amount: number) {
  const [inv] = await tx`select status from invoices where id = ${invoiceId}`;
  if (inv?.status !== "draft") throw new UserError("確定済みの請求書は変更できません");
  const [{ c }] = await tx`select count(*)::int as c from invoice_items where invoice_id = ${invoiceId}`;
  await tx`insert into invoice_items (invoice_id, sort, description, quantity, unit, unit_price, amount) values (${invoiceId}, ${c}, ${description}, 1, '式', ${amount}, ${amount})`;
  await recalcInvoice(tx, invoiceId);
  await audit(tx, uid, "ADJUST", "invoice", invoiceId, { after: { description, amount } });
}
export async function recalcInvoice(tx: Tx, invoiceId: string) {
  const items = await tx`select amount, tax_rate from invoice_items where invoice_id = ${invoiceId}`;
  const [s] = await tx`select tax_rounding from company_settings where id = 1`;
  const t = calcInvoice(items.map((i) => ({ quantityX1000: 1000, unitPrice: Math.abs(N(i.amount)), taxCategory: i.tax_rate === 8 ? "T8" : i.tax_rate === 0 ? "EXEMPT" : "T10", isDiscount: N(i.amount) < 0 })), { rounding: s.tax_rounding });
  await tx`update invoices set subtotal = ${t.subtotal - t.discountTotal}, tax_total = ${t.taxTotal}, total = ${t.total}, breakdown = ${tx.json(t.breakdown as never)} where id = ${invoiceId}`;
}

/** 確定：番号採番・スナップショット・二重請求防止（UNIQUE）・確定売上の計上 */
export async function issueInvoice(tx: Tx, uid: string, invoiceId: string) {
  const [inv] = await tx`select * from invoices where id = ${invoiceId} for update`;
  if (!inv || inv.status !== "draft") throw new UserError("下書きの請求書だけ確定できます");
  if (N(inv.total) <= 0) throw new UserError("請求金額が0円以下です");
  const [co] = await tx`select * from company_settings where id = 1`;
  const [cl] = await tx`select * from clients where id = ${inv.client_id}`;
  const ym = String(inv.issue_date instanceof Date ? inv.issue_date.toISOString() : inv.issue_date).slice(0, 7).replace("-", "");
  const scope = `${co.invoice_prefix}${ym}`;
  const [seq] = await tx`insert into invoice_number_sequences (scope, last_number) values (${scope}, 1) on conflict (scope) do update set last_number = invoice_number_sequences.last_number + 1 returning last_number`;
  const number = `${co.invoice_prefix ? co.invoice_prefix + "-" : ""}${ym}-${String(seq.last_number).padStart(4, "0")}`;
  try {
    await tx`update invoice_source_links set billed_daily_report_id = daily_report_id, billed_revenue_entry_id = revenue_entry_id where invoice_id = ${invoiceId}`;
  } catch {
    throw new UserError("この請求書の日報・売上の一部は、すでに別の請求書で請求済みです（二重請求を防止しました）");
  }
  const items = await tx`select * from invoice_items where invoice_id = ${invoiceId} order by sort`;
  // 人工契約の明細は、確定時に確定売上として計上する（請負の売上計上は確定に変える）
  const issueMonthEnd = monthEndOf(String(inv.billing_month instanceof Date ? inv.billing_month.toISOString() : inv.billing_month));
  for (const it of items) {
    if (it.project_id && (it.unit === "人工" || it.unit === "時間")) {
      await tx`insert into revenue_entries (project_id, recognized_on, kind, status, description, quantity, unit_price, amount, invoice_id)
        values (${it.project_id}, ${issueMonthEnd}, ${it.unit === "人工" ? "manday" : "overtime"}, 'confirmed', ${it.description}, ${it.quantity}, ${it.unit_price}, ${it.amount}, ${invoiceId})`;
    } else if (it.project_id === null && N(it.amount) !== 0) {
      // 本部で追加した調整明細は、取引先の最初の現場に紐付けず売上（追加/減額）として計上しない（明細のみ）
    }
  }
  await tx`update revenue_entries set status = 'confirmed', invoice_id = ${invoiceId} where id in (select revenue_entry_id from invoice_source_links where invoice_id = ${invoiceId} and revenue_entry_id is not null)`;
  const snapshot = { company: co, client: cl, items, invoice: { ...inv, number } };
  await tx`update invoices set status = 'issued', number = ${number}, version = 1, issued_at = now(), snapshot = ${tx.json(snapshot as never)} where id = ${invoiceId}`;
  await audit(tx, uid, "ISSUE", "invoice", invoiceId, { after: { number, total: N(inv.total) } });
  return number;
}

export async function cancelInvoice(tx: Tx, uid: string, invoiceId: string, reason: string) {
  if (!reason.trim()) throw new UserError("取消の理由を入力してください");
  const [inv] = await tx`select * from invoices where id = ${invoiceId}`;
  if (!inv || inv.status === "cancelled") throw new UserError("取り消せる請求書がありません");
  const paid = await tx`select coalesce(sum(a.amount),0)::bigint as s from payment_allocations a join payments p on p.id = a.payment_id where a.invoice_id = ${invoiceId} and p.status = 'active'`;
  if (N(paid[0].s) > 0) throw new UserError("入金が登録されている請求書は取り消せません。先に入金を取り消してください");
  await tx`update invoice_source_links set billed_daily_report_id = null, billed_revenue_entry_id = null where invoice_id = ${invoiceId}`;
  await tx`delete from revenue_entries where invoice_id = ${invoiceId} and kind in ('manday','overtime')`; // 締め済みの月なら DB が拒否する
  await tx`update revenue_entries set status = 'estimate', invoice_id = null where invoice_id = ${invoiceId}`;
  await tx`update invoices set status = 'cancelled', cancelled_at = now(), cancel_reason = ${reason} where id = ${invoiceId}`;
  await audit(tx, uid, "CANCEL", "invoice", invoiceId, { before: { number: inv.number, total: N(inv.total) }, reason });
}

// ---------- 入金 ----------
export interface InvoiceBalance { id: string; number: string; client_id: string; client_name: string; billing_month: string; issue_date: string; due_date: string | null; total: number; settled: number; received: number; outstanding: number; payStatus: string }
export async function invoiceBalances(tx: Tx, where = tx``): Promise<InvoiceBalance[]> {
  const rows = await tx`select i.id, i.number, i.client_id, c.name as client_name, i.billing_month::text, i.issue_date::text, i.due_date::text, i.total, i.status,
    coalesce((select sum(a.amount + a.fee_amount + a.adjustment) from payment_allocations a join payments p on p.id = a.payment_id where a.invoice_id = i.id and p.status = 'active'),0)::bigint as settled,
    coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id where a.invoice_id = i.id and p.status = 'active'),0)::bigint as received
    from invoices i join clients c on c.id = i.client_id where i.status = 'issued' ${where} order by i.issue_date desc, i.number desc`;
  const today = todayJST();
  return rows.map((r) => {
    const outstanding = N(r.total) - N(r.settled);
    const status = outstanding <= 0 ? "入金済" : r.due_date && r.due_date < today ? "期限超過" : N(r.settled) > 0 ? "一部入金" : "未入金";
    return { id: r.id, number: r.number, client_id: r.client_id, client_name: r.client_name, billing_month: r.billing_month, issue_date: r.issue_date, due_date: r.due_date, total: N(r.total), settled: N(r.settled), received: N(r.received), outstanding, payStatus: status };
  });
}
export async function registerPayment(tx: Tx, uid: string, d: { client_id: string; paid_on: string; amount: number; notes: string; allocations: { invoice_id: string; amount: number; fee: number; adjustment: number }[] }) {
  if (d.amount <= 0) throw new UserError("入金金額を入力してください");
  const sum = d.allocations.reduce((s, a) => s + a.amount, 0);
  if (sum > d.amount) throw new UserError("請求書への充当額が入金金額を超えています");
  const bal = await invoiceBalances(tx, tx`and i.client_id = ${d.client_id}`);
  for (const a of d.allocations) {
    const b = bal.find((x) => x.id === a.invoice_id);
    if (!b) throw new UserError("この取引先の請求書ではありません");
    if (a.amount + a.fee + a.adjustment > b.outstanding) throw new UserError(`請求書 ${b.number} の未入金残高（${b.outstanding.toLocaleString()}円）を超えています`);
  }
  const fee = d.allocations.reduce((s, a) => s + a.fee, 0);
  const [p] = await tx`insert into payments (client_id, paid_on, amount, fee, notes) values (${d.client_id}, ${d.paid_on}, ${d.amount}, ${fee}, ${d.notes}) returning id`;
  for (const a of d.allocations) await tx`insert into payment_allocations (payment_id, invoice_id, amount, fee_amount, adjustment) values (${p.id}, ${a.invoice_id}, ${a.amount}, ${a.fee}, ${a.adjustment})`;
  await audit(tx, uid, "CREATE", "payment", p.id, { after: d });
  return p.id as string;
}
export async function cancelPayment(tx: Tx, uid: string, id: string, reason: string) {
  if (!reason.trim()) throw new UserError("取消の理由を入力してください");
  await tx`update payments set status = 'cancelled', notes = notes || ${" / 取消：" + reason} where id = ${id}`;
  await audit(tx, uid, "CANCEL", "payment", id, { reason });
}

// ---------- PL ----------
export async function monthlyPL(tx: Tx, from: string, to: string, projectId?: string): Promise<PL> {
  const pf = projectId ? tx`and project_id = ${projectId}` : tx``;
  const [s] = await tx`select coalesce(sum(amount),0)::bigint as v from revenue_entries where status = 'confirmed' and recognized_on between ${from} and ${to} ${pf}`;
  const labor = await tx`select project_id, outsource, amount from app.labor_cost_by_project(${monthStartOf(from)}, ${monthStartOf(to)})`;
  const ex = await tx`select e.classification, c.cost_type, sum(e.amount_excl)::bigint as v from expenses e join expense_categories c on c.id = e.category_id
    where e.approval_status = 'approved' and e.used_on between ${from} and ${to} ${projectId ? tx`and e.project_id = ${projectId}` : tx``} group by e.classification, c.cost_type`;
  const exp = (cls: string, types: (string | null)[]) => ex.filter((r) => r.classification === cls && types.includes(r.cost_type)).reduce((a, r) => a + N(r.v), 0);
  const lab = labor.filter((r) => (projectId ? r.project_id === projectId : r.project_id !== null));
  return makePL({
    sales: N(s.v),
    labor: lab.filter((r) => !r.outsource).reduce((a, r) => a + N(r.amount), 0),
    outsource: lab.filter((r) => r.outsource).reduce((a, r) => a + N(r.amount), 0) + exp("project_cost", ["outsource"]),
    material: exp("project_cost", ["material"]),
    transport: exp("project_cost", ["highway", "parking", "transport"]),
    tools: exp("project_cost", ["tools"]),
    otherDirect: exp("project_cost", ["other_direct", null]),
    sga: projectId ? 0 : ex.filter((r) => r.classification === "sga").reduce((a, r) => a + N(r.v), 0) + labor.filter((r) => r.project_id === null).reduce((a, r) => a + N(r.amount), 0),
  });
}
export async function plSeries(tx: Tx, startMonth: string, months: number) {
  const out: { ym: string; label: string; pl: PL }[] = [];
  const [y, m] = parts(startMonth);
  for (let k = 0; k < months; k++) {
    const [yy, mm] = addMonths(y, m, k);
    const from = `${yy}-${String(mm).padStart(2, "0")}-01`;
    out.push({ ym: from.slice(0, 7), label: `${mm}月`, pl: await monthlyPL(tx, from, monthEnd(yy, mm)) });
  }
  return { months: out, total: sumPL(out.map((x) => x.pl)) };
}

/** 売上見込（人工：承認済みで未請求の日報、請負：未確定の売上計上） */
export async function expectedSales(tx: Tx, from: string, to: string) {
  const reps = await tx`select d.project_id, d.work_date::text, d.man_days::text, d.overtime_hours::text from daily_reports d join projects p on p.id = d.project_id
    where p.contract_type = 'manday' and d.status = 'approved' and d.work_date between ${from} and ${to} and not exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id)`;
  const byP = new Map<string, typeof reps>();
  for (const r of reps) byP.set(r.project_id, [...(byP.get(r.project_id) ?? []), r] as never);
  let total = 0;
  for (const [pid, rows] of byP) {
    const rates = (await tx`select effective_from::text, bill_manday_rate, bill_overtime_rate from project_rate_history where project_id = ${pid}`).map((r) => ({ effective_from: r.effective_from, bill_manday_rate: N(r.bill_manday_rate), bill_overtime_rate: N(r.bill_overtime_rate) }));
    total += mandayRevenue(rows.map((r) => ({ work_date: r.work_date, project_id: pid, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) })), rates).total;
  }
  const [l] = await tx`select coalesce(sum(amount),0)::bigint as v from revenue_entries where status = 'estimate' and recognized_on between ${from} and ${to}`;
  return total + N(l.v);
}

// ---------- 資金繰り ----------
export async function cashPosition(tx: Tx, asOf: string) {
  const [co] = await tx`select opening_cash, opening_cash_date::text from company_settings where id = 1`;
  const from = co.opening_cash_date;
  const [inP] = await tx`select coalesce(sum(amount),0)::bigint as v from payments where status = 'active' and paid_on between ${from} and ${asOf}`;
  const [outE] = await tx`select coalesce(sum(amount_incl),0)::bigint as v from expenses where approval_status <> 'rejected' and payment_method <> 'staff_advance' and payment_status = 'paid' and paid_on between ${from} and ${asOf}`;
  const [outR] = await tx`select coalesce(sum(amount),0)::bigint as v from reimbursements where status = 'paid' and paid_on between ${from} and ${asOf}`;
  const [ct] = await tx`select coalesce(sum(case when direction='in' then amount else -amount end),0)::bigint as v from cash_transactions where kind = 'actual' and txn_date between ${from} and ${asOf}`;
  return N(co.opening_cash) + N(inP.v) - N(outE.v) - N(outR.v) + N(ct.v);
}
export async function cashForecast(tx: Tx, today: string) {
  const [y, m] = parts(today);
  const out: { label: string; from: string; to: string; inflow: number; outflow: number }[] = [];
  const bal = await invoiceBalances(tx);
  const [adv] = await tx`select coalesce(sum(amount_incl),0)::bigint as v from expenses where payment_method = 'staff_advance' and approval_status = 'approved' and payment_status = 'unpaid'`;
  for (let k = 0; k < 3; k++) {
    const [yy, mm] = addMonths(y, m, k);
    const from = k === 0 ? today : `${yy}-${String(mm).padStart(2, "0")}-01`;
    const to = monthEnd(yy, mm);
    const inflow = bal.filter((b) => b.outstanding > 0 && b.due_date && b.due_date >= from && b.due_date <= to).reduce((s, b) => s + b.outstanding, 0);
    const [pl] = await tx`select coalesce(sum(case when direction='in' then amount else 0 end),0)::bigint as i, coalesce(sum(case when direction='out' then amount else 0 end),0)::bigint as o from cash_transactions where kind = 'planned' and txn_date between ${from} and ${to}`;
    out.push({ label: `${mm}月`, from, to, inflow: inflow + N(pl.i), outflow: N(pl.o) + (k === 0 ? N(adv.v) : 0) });
  }
  return { months: out, overdue: bal.filter((b) => b.payStatus === "期限超過").reduce((s, b) => s + b.outstanding, 0) };
}
