import "server-only";
import type { Tx } from "../db";
import { monthlyPL } from "./finance";
import { mandayRevenue, x100 } from "@/lib/calc/labor";

/** 現場別の集計（総人工・残業・稼働スタッフ・売上見込/確定・原価内訳・粗利益・予算差） */
export async function projectStats(tx: Tx, projectId: string) {
  const [p] = await tx`select * from projects where id = ${projectId}`;
  const [w] = await tx`select coalesce(sum(man_days),0)::text as md, coalesce(sum(overtime_hours),0)::text as ot, count(distinct employee_id)::int as staff from daily_reports where project_id = ${projectId} and status = 'approved'`;
  const pl = await monthlyPL(tx, "2000-01-01", "2999-12-31", projectId);
  let expected = 0;
  if (p.contract_type === "manday") {
    const reps = await tx`select work_date::text, man_days::text, overtime_hours::text from daily_reports d where project_id = ${projectId} and status = 'approved' and not exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id)`;
    const rates = (await tx`select effective_from::text, bill_manday_rate, bill_overtime_rate from project_rate_history where project_id = ${projectId}`).map((r) => ({ effective_from: r.effective_from, bill_manday_rate: Number(r.bill_manday_rate), bill_overtime_rate: Number(r.bill_overtime_rate) }));
    expected = mandayRevenue(reps.map((r) => ({ work_date: r.work_date, project_id: projectId, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) })), rates).total;
  }
  const [est] = await tx`select coalesce(sum(amount),0)::bigint as v from revenue_entries where project_id = ${projectId} and status = 'estimate'`;
  return { p, manDays: w.md, overtime: w.ot, staff: w.staff, pl, expectedSales: pl.sales + expected + Number(est.v), budgetDiff: p.budget_cost === null ? null : Number(p.budget_cost) - pl.projectCost };
}
