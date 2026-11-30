import { notFound } from "next/navigation";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, TableWrap } from "@/components/ui";
import { ProjectForm } from "@/components/master-forms";
import { options } from "@/lib/server/options";
import { projectStats } from "@/lib/server/services/project-stats";
import { yen, num, CONTRACT, REVENUE_KIND } from "@/lib/format";
import { pct } from "@/lib/calc/pl";

export const dynamic = "force-dynamic";

export default async function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const d = await withUser(async (tx) => {
    const [p] = await tx`select id, client_id, business_no, name, sheet_label, address, coalesce(trade_id::text,'') as trade_id, manager, start_date::text, end_planned_date::text, completed_date::text, contract_type, contract_amount, budget_cost, status, notes from projects where id = ${id}`;
    if (!p) return null;
    const [rate] = await tx`select effective_from::text, bill_manday_rate, bill_overtime_rate from project_rate_history where project_id = ${id} order by effective_from desc limit 1`;
    const staff = await tx`select e.name, sum(d.man_days)::text as md from daily_reports d join employees e on e.id = d.employee_id where d.project_id = ${id} and d.status = 'approved' group by e.name order by e.name`;
    const rev = await tx`select recognized_on::text, kind, status, description, amount from revenue_entries where project_id = ${id} order by recognized_on`;
    return { p, rate, staff, rev, s: await projectStats(tx, id), o: await options(tx) };
  });
  if (!d) notFound();
  const pl = d.s.pl;
  return (
    <div className="space-y-4">
      <PageHeader title={d.p.sheet_label} description={`${CONTRACT[d.p.contract_type]}${d.p.contract_amount ? `・請負金額 ${yen(Number(d.p.contract_amount))}` : ""}`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="総人工数" value={num(d.s.manDays)} /><Stat label="残業時間" value={num(d.s.overtime)} /><Stat label="稼働スタッフ" value={`${d.s.staff}名`} />
        <Stat label="売上見込" value={yen(d.s.expectedSales)} /><Stat label="確定売上" value={yen(pl.sales)} /><Stat label="粗利益" value={yen(pl.grossProfit)} sub={`粗利益率 ${pct(pl.grossMargin)}`} tone={pl.grossProfit < 0 ? "red" : "green"} />
        <Stat label="人件費" value={yen(pl.labor)} /><Stat label="外注費" value={yen(pl.outsource)} /><Stat label="材料費" value={yen(pl.material)} /><Stat label="交通費" value={yen(pl.transport)} /><Stat label="その他原価" value={yen(pl.tools + pl.otherDirect)} />
        <Stat label="予算との差額" value={d.s.budgetDiff === null ? "予算なし" : yen(d.s.budgetDiff)} tone={d.s.budgetDiff !== null && d.s.budgetDiff < 0 ? "red" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="稼働スタッフ（承認済）"><TableWrap><table className="data"><thead><tr><th>スタッフ</th><th className="num">人工</th></tr></thead><tbody>{d.staff.map((s) => <tr key={s.name}><td>{s.name}</td><td className="num">{num(s.md)}</td></tr>)}</tbody></table></TableWrap></Card>
        <Card title="売上の計上"><TableWrap><table className="data"><thead><tr><th>計上日</th><th>種類</th><th>内容</th><th>状態</th><th className="num">金額</th></tr></thead><tbody>{d.rev.map((r, i) => <tr key={i}><td>{r.recognized_on}</td><td>{REVENUE_KIND[r.kind]}</td><td>{r.description}</td><td>{r.status === "confirmed" ? "確定" : "見込"}</td><td className="num">{yen(Number(r.amount))}</td></tr>)}</tbody></table></TableWrap></Card>
      </div>
      <Card title="現場の情報"><ProjectForm p={d.p} clients={d.o.clients} trades={d.o.trades} rate={d.rate} /></Card>
    </div>
  );
}
