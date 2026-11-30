// 本部の業務処理（日報承認・経費承認・立替精算・人件費・月締め・変更確認）。すべて利用者として実行（RLS適用）。
import "server-only";
import { type Tx, UserError } from "../db";
import { audit } from "../audit";
import { calcPayroll, x100, type Rate, type EmploymentType } from "@/lib/calc/labor";
import { monthEnd, parts } from "@/lib/calc/dates";

const monthRange = (month: string) => { const [y, m] = parts(month); return { start: `${month.slice(0, 7)}-01`, end: monthEnd(y, m) }; };

// ---------- 日報 ----------
export async function approveReports(tx: Tx, uid: string, ids: string[]) {
  if (!ids.length) throw new UserError("日報を選んでください");
  const r = await tx`update daily_reports set status = 'approved', approved_by = ${uid}, approved_at = now(), return_reason = '' where id in ${tx(ids)} and status <> 'approved' returning id`;
  for (const x of r) await audit(tx, uid, "APPROVE", "daily_report", x.id);
  return r.length;
}
export async function returnReport(tx: Tx, uid: string, id: string, reason: string) {
  if (!reason.trim()) throw new UserError("差し戻しの理由を入力してください");
  const billed = await tx`select 1 from invoice_source_links where billed_daily_report_id = ${id}`;
  if (billed.length) throw new UserError("請求済みの日報は差し戻せません。先に請求書を取り消してください");
  await tx`update daily_reports set status = 'returned', return_reason = ${reason}, approved_by = null, approved_at = null where id = ${id}`;
  await audit(tx, uid, "RETURN", "daily_report", id, { reason });
}
export async function saveReport(tx: Tx, uid: string, id: string | null, d: { work_date: string; employee_id: string; project_id: string; trade_id: string | null; man_days: string; overtime_hours: string; description: string; notes: string }, reason: string) {
  if (x100(d.man_days) <= 0 || x100(d.man_days) > 300) throw new UserError("人工数は0.5〜3で入力してください");
  if (id) {
    if (!reason.trim()) throw new UserError("修正理由を入力してください");
    const billed = await tx`select 1 from invoice_source_links where billed_daily_report_id = ${id}`;
    if (billed.length) throw new UserError("請求済みの日報は修正できません。請求書を取り消してから修正してください");
    const [before] = await tx`select * from daily_reports where id = ${id}`;
    await tx`update daily_reports set work_date = ${d.work_date}, employee_id = ${d.employee_id}, project_id = ${d.project_id}, trade_id = ${d.trade_id}, man_days = ${d.man_days},
      overtime_hours = ${d.overtime_hours}, description = ${d.description}, notes = ${d.notes}, status = 'pending', approved_by = null, approved_at = null where id = ${id}`;
    await audit(tx, uid, "EDIT", "daily_report", id, { before, after: d, reason });
    return id;
  }
  const [x] = await tx`insert into daily_reports (work_date, employee_id, project_id, trade_id, man_days, overtime_hours, description, notes, source)
    values (${d.work_date}, ${d.employee_id}, ${d.project_id}, ${d.trade_id}, ${d.man_days}, ${d.overtime_hours}, ${d.description}, ${d.notes}, 'office') returning id`;
  await audit(tx, uid, "CREATE", "daily_report", x.id, { after: d, reason: reason || "本部で登録" });
  return x.id as string;
}

// ---------- 経費 ----------
export async function decideExpense(tx: Tx, uid: string, id: string, action: "approve" | "reject" | "reopen", note = "") {
  const status = action === "approve" ? "approved" : action === "reject" ? "rejected" : "pending";
  if (action !== "approve") {
    const r = await tx`select 1 from reimbursement_items where active_expense_id = ${id}`;
    if (r.length) throw new UserError("立替精算済みの経費です。先に精算を取り消してください");
  }
  await tx`update expenses set approval_status = ${status} where id = ${id}`;
  await tx`insert into expense_approvals (expense_id, action, actor, note) values (${id}, ${action}, ${uid}, ${note})`;
}
export async function classifyExpense(tx: Tx, uid: string, id: string, classification: "project_cost" | "sga", categoryId: string) {
  const [before] = await tx`select classification, category_id, project_id from expenses where id = ${id}`;
  if (classification === "project_cost" && !before.project_id) throw new UserError("現場原価にするには現場が必要です");
  await tx`update expenses set classification = ${classification}, category_id = ${categoryId} where id = ${id}`;
  await audit(tx, uid, "CLASSIFY", "expense", id, { before, after: { classification, categoryId } });
}
export async function saveOfficeExpense(tx: Tx, uid: string, d: { used_on: string; category_id: string; project_id: string | null; payee: string; amount_incl: number; tax_rate: number; payment_method: string; notes: string }) {
  const [cat] = await tx`select kind from expense_categories where id = ${d.category_id}`;
  if (!cat) throw new UserError("経費科目を選んでください");
  if (cat.kind === "project_cost" && !d.project_id) throw new UserError("現場原価の科目は現場を選んでください");
  const tax = d.tax_rate ? Math.round((d.amount_incl * d.tax_rate) / (100 + d.tax_rate)) : 0;
  const [x] = await tx`insert into expenses (used_on, project_id, category_id, classification, payee, amount_incl, tax_rate, amount_excl, tax_amount, payment_method, notes, source, approval_status, payment_status, paid_on)
    values (${d.used_on}, ${d.project_id}, ${d.category_id}, ${cat.kind}, ${d.payee}, ${d.amount_incl}, ${d.tax_rate}, ${d.amount_incl - tax}, ${tax}, ${d.payment_method}, ${d.notes}, 'office', 'approved', 'paid', ${d.used_on}) returning id`;
  await audit(tx, uid, "CREATE", "expense", x.id, { after: d });
  return x.id as string;
}

/** 立替精算：承認済みのスタッフ立替だけ。1つの経費は1回しか精算できない（DBのUNIQUEでも防止） */
export async function reimburse(tx: Tx, uid: string, employeeId: string, expenseIds: string[], paidOn: string) {
  if (!expenseIds.length) throw new UserError("精算する経費を選んでください");
  const rows = await tx`select id, amount_incl, approval_status, payment_method, employee_id from expenses where id in ${tx(expenseIds)}`;
  for (const r of rows) {
    if (r.employee_id !== employeeId || r.payment_method !== "staff_advance") throw new UserError("このスタッフの立替経費ではないものが含まれています");
    if (r.approval_status !== "approved") throw new UserError("未承認の経費は精算できません");
  }
  const total = rows.reduce((s, r) => s + Number(r.amount_incl), 0);
  const [rb] = await tx`insert into reimbursements (employee_id, paid_on, amount) values (${employeeId}, ${paidOn}, ${total}) returning id`;
  for (const r of rows) {
    await tx`insert into reimbursement_items (reimbursement_id, expense_id, amount, active_expense_id) values (${rb.id}, ${r.id}, ${r.amount_incl}, ${r.id})`;
    await tx`update expenses set payment_status = 'paid', paid_on = ${paidOn} where id = ${r.id}`;
  }
  await audit(tx, uid, "REIMBURSE", "reimbursement", rb.id, { after: { employeeId, expenseIds, total } });
  return { id: rb.id as string, total };
}
export async function cancelReimbursement(tx: Tx, uid: string, id: string, reason: string) {
  if (!reason.trim()) throw new UserError("理由を入力してください");
  const items = await tx`update reimbursement_items set active_expense_id = null where reimbursement_id = ${id} returning expense_id`;
  await tx`update reimbursements set status = 'cancelled', notes = ${reason} where id = ${id}`;
  for (const i of items) await tx`update expenses set payment_status = 'unpaid', paid_on = null where id = ${i.expense_id}`;
  await audit(tx, uid, "CANCEL", "reimbursement", id, { reason });
}

// ---------- 人件費 ----------
export async function computePayrollMonth(tx: Tx, uid: string, month: string) {
  const { start, end } = monthRange(month);
  const emps = await tx`select id, name, employment_type from employees where (hire_date is null or hire_date <= ${end}) and (leave_date is null or leave_date >= ${start})`;
  const results: { name: string; total: number; missingRate: boolean; skipped?: string }[] = [];
  for (const e of emps) {
    const [existing] = await tx`select id, status, adjustment from payroll_records where month = ${start} and employee_id = ${e.id}`;
    if (existing?.status === "confirmed") { results.push({ name: e.name, total: 0, missingRate: false, skipped: "確定済み" }); continue; }
    const rates = (await tx`select effective_from::text, monthly_salary, daily_wage, manday_rate, overtime_rate, outsource_rate from employee_rate_history where employee_id = ${e.id}`) as unknown as Rate[];
    const rows = (await tx`select work_date::text, project_id, man_days::text, overtime_hours::text from daily_reports where employee_id = ${e.id} and status = 'approved' and work_date between ${start} and ${end}`).map((r) => ({ work_date: r.work_date, project_id: r.project_id, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) }));
    if (!rows.length && e.employment_type !== "monthly") continue;
    const c = calcPayroll(e.employment_type as EmploymentType, rates.map((r) => ({ ...r, monthly_salary: r.monthly_salary === null ? null : Number(r.monthly_salary), daily_wage: r.daily_wage === null ? null : Number(r.daily_wage), manday_rate: r.manday_rate === null ? null : Number(r.manday_rate), overtime_rate: r.overtime_rate === null ? null : Number(r.overtime_rate), outsource_rate: r.outsource_rate === null ? null : Number(r.outsource_rate) })), rows, end);
    const adj = Number(existing?.adjustment ?? 0);
    const total = c.base + c.overtime + adj;
    const [rec] = await tx`insert into payroll_records (month, employee_id, work_days, man_days, overtime_hours, base_amount, overtime_amount, adjustment, total)
      values (${start}, ${e.id}, ${c.work_days}, ${c.man_days_x100 / 100}, ${c.overtime_x100 / 100}, ${c.base}, ${c.overtime}, ${adj}, ${total})
      on conflict (month, employee_id) do update set work_days = excluded.work_days, man_days = excluded.man_days, overtime_hours = excluded.overtime_hours,
        base_amount = excluded.base_amount, overtime_amount = excluded.overtime_amount, total = excluded.total returning id`;
    await tx`delete from payroll_allocations where payroll_record_id = ${rec.id}`;
    const alloc = new Map(c.allocations);
    alloc.set(null, (alloc.get(null) ?? 0) + adj); // 調整額は本部負担
    for (const [p, a] of alloc) if (a !== 0 || p === null) await tx`insert into payroll_allocations (payroll_record_id, project_id, amount) values (${rec.id}, ${p}, ${a})`;
    results.push({ name: e.name, total, missingRate: c.missingRate });
  }
  await audit(tx, uid, "COMPUTE", "payroll", start);
  return results;
}
export async function setPayrollAdjustment(tx: Tx, uid: string, id: string, adjustment: number) {
  const [r] = await tx`select status, base_amount, overtime_amount, adjustment from payroll_records where id = ${id}`;
  if (r.status === "confirmed") throw new UserError("確定済みの人件費は変更できません");
  const total = Number(r.base_amount) + Number(r.overtime_amount) + adjustment;
  await tx`update payroll_records set adjustment = ${adjustment}, total = ${total} where id = ${id}`;
  const [hq] = await tx`select id, amount from payroll_allocations where payroll_record_id = ${id} and project_id is null`;
  const diff = adjustment - Number(r.adjustment);
  if (hq) await tx`update payroll_allocations set amount = amount + ${diff} where id = ${hq.id}`;
  else await tx`insert into payroll_allocations (payroll_record_id, project_id, amount) values (${id}, null, ${diff})`;
  await audit(tx, uid, "ADJUST", "payroll", id, { before: r, after: { adjustment } });
}
export async function confirmPayroll(tx: Tx, uid: string, month: string) {
  const r = await tx`update payroll_records set status = 'confirmed', confirmed_at = now() where month = ${month} and status = 'estimate' returning id`;
  await audit(tx, uid, "CONFIRM", "payroll", month);
  return r.length;
}

// ---------- 月締め ----------
export async function closeMonth(tx: Tx, uid: string, month: string) {
  const { start, end } = monthRange(month);
  const pending = await tx`select count(*)::int as c from daily_reports where work_date between ${start} and ${end} and status <> 'approved'`;
  const pendExp = await tx`select count(*)::int as c from expenses where used_on between ${start} and ${end} and approval_status = 'pending'`;
  const conflicts = await tx`select count(*)::int as c from sync_conflicts where status = 'open'`;
  if (pending[0].c || pendExp[0].c) throw new UserError(`未承認の日報 ${pending[0].c}件・経費 ${pendExp[0].c}件があります。すべて承認（または差し戻し・却下）してから締めてください`);
  if (conflicts[0].c) throw new UserError(`確認が必要な変更が ${conflicts[0].c}件あります。先に対応してください`);
  await tx`insert into monthly_closings (month, status, closed_by, closed_at) values (${start}, 'closed', ${uid}, now())
    on conflict (month) do update set status = 'closed', closed_by = ${uid}, closed_at = now()`;
  await audit(tx, uid, "CLOSE", "month", start);
}
export async function reopenMonth(tx: Tx, uid: string, month: string, reason: string) {
  if (!reason.trim()) throw new UserError("締め解除の理由を入力してください");
  const r = await tx`update monthly_closings set status = 'open', reopened_by = ${uid}, reopened_at = now(), reopen_reason = ${reason} where month = ${month} returning month`;
  if (!r.length) throw new UserError("締め解除できませんでした（管理者だけが解除できます）");
  await audit(tx, uid, "REOPEN", "month", month, { reason });
}
