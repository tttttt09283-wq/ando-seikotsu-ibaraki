import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, Select, Badge, LinkButton, TableWrap, Empty } from "@/components/ui";
import { MonthPicker } from "@/components/month-picker";
import { ReportsTable } from "@/components/reports-table";
import { pickMonth } from "@/lib/server/month";
import { options } from "@/lib/server/options";
import { num } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Reports({ searchParams }: { searchParams: Promise<{ month?: string; status?: string; employee?: string; project?: string }> }) {
  const sp = await searchParams;
  const m = pickMonth(sp.month);
  const d = await withUser(async (tx) => {
    const o = await options(tx);
    const rows = await tx`select d.id, d.work_date::text, e.name as employee, p.sheet_label as project, t.name as trade, d.man_days::text, d.overtime_hours::text, d.description, d.status, d.source, d.return_reason,
        exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id) as billed
      from daily_reports d join employees e on e.id = d.employee_id join projects p on p.id = d.project_id left join trades t on t.id = d.trade_id
      where d.work_date between ${m.start} and ${m.end}
      ${sp.status ? tx`and d.status = ${sp.status}` : tx``} ${sp.employee ? tx`and d.employee_id = ${sp.employee}` : tx``} ${sp.project ? tx`and d.project_id = ${sp.project}` : tx``}
      order by d.work_date desc, e.name`;
    const byStaff = await tx`select e.name, count(distinct d.work_date)::int as days, sum(d.man_days)::text as md, sum(d.overtime_hours)::text as ot from daily_reports d join employees e on e.id = d.employee_id
      where d.status = 'approved' and d.work_date between ${m.start} and ${m.end} group by e.name order by e.name`;
    const byProject = await tx`select p.sheet_label as name, count(distinct d.employee_id)::int as people, count(distinct d.work_date)::int as days, sum(d.man_days)::text as md, sum(d.overtime_hours)::text as ot from daily_reports d join projects p on p.id = d.project_id
      where d.status = 'approved' and d.work_date between ${m.start} and ${m.end} group by p.sheet_label order by p.sheet_label`;
    const byMonth = await tx`select to_char(work_date, 'YYYY-MM') as ym, sum(man_days)::text as md, sum(overtime_hours)::text as ot, count(*)::int as c from daily_reports where status = 'approved' group by 1 order by 1 desc limit 12`;
    return { o, rows, byStaff, byProject, byMonth };
  });
  const pending = d.rows.filter((r) => r.status === "pending").length;
  return (
    <div className="space-y-4">
      <PageHeader title="日報・人工" description="現場シートから取り込んだ日報を確認・承認します。承認した日報が人件費・売上・請求書の計算に使われます。" actions={<LinkButton href="/reports/new" variant="secondary">＋ 本部で日報を登録</LinkButton>} />
      <MonthPicker ym={m.ym} extra={<>
        <Select name="status" defaultValue={sp.status ?? ""} className="w-36"><option value="">すべて</option><option value="pending">未確認</option><option value="approved">承認済</option><option value="returned">差し戻し</option></Select>
        <Select name="employee" defaultValue={sp.employee ?? ""} className="w-40"><option value="">全スタッフ</option>{d.o.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
        <Select name="project" defaultValue={sp.project ?? ""} className="w-48"><option value="">全現場</option>{d.o.projects.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
      </>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="表示中の日報" value={`${d.rows.length}件`} />
        <Stat label="未確認" value={`${pending}件`} tone={pending ? "orange" : undefined} />
        <Stat label="承認済の人工数" value={num(d.rows.filter((r) => r.status === "approved").reduce((s, r) => s + Number(r.man_days), 0))} />
        <Stat label="承認済の残業時間" value={num(d.rows.filter((r) => r.status === "approved").reduce((s, r) => s + Number(r.overtime_hours), 0))} />
      </div>
      {d.rows.length ? <ReportsTable rows={d.rows.map((r) => ({ id: r.id, work_date: r.work_date, employee: r.employee, project: r.project, trade: r.trade ?? "", man_days: r.man_days, overtime_hours: r.overtime_hours, description: r.description, status: r.status, source: r.source, billed: r.billed, return_reason: r.return_reason }))} /> : <Empty title="この条件の日報はありません" />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={`スタッフ別（${m.label}・承認済）`}><TableWrap><table className="data"><thead><tr><th>スタッフ</th><th className="num">出勤日数</th><th className="num">人工</th><th className="num">残業</th></tr></thead><tbody>{d.byStaff.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{r.days}</td><td className="num">{num(r.md)}</td><td className="num">{num(r.ot)}</td></tr>)}</tbody></table></TableWrap></Card>
        <Card title={`現場別（${m.label}・承認済）`}><TableWrap><table className="data"><thead><tr><th>現場</th><th className="num">人数</th><th className="num">日数</th><th className="num">人工</th></tr></thead><tbody>{d.byProject.map((r) => <tr key={r.name}><td>{r.name}</td><td className="num">{r.people}</td><td className="num">{r.days}</td><td className="num">{num(r.md)}</td></tr>)}</tbody></table></TableWrap></Card>
        <Card title="月別（承認済）"><TableWrap><table className="data"><thead><tr><th>月</th><th className="num">件数</th><th className="num">人工</th><th className="num">残業</th></tr></thead><tbody>{d.byMonth.map((r) => <tr key={r.ym}><td><Link href={`/reports?month=${r.ym}`} className="underline">{r.ym}</Link></td><td className="num">{r.c}</td><td className="num">{num(r.md)}</td><td className="num">{num(r.ot)}</td></tr>)}</tbody></table></TableWrap></Card>
      </div>
      <p className="text-xs text-slate-500">出勤日数は、同じスタッフの同じ日の日報が複数あっても1日として数えます。<Badge>本部</Badge>は本部で登録した日報です。</p>
    </div>
  );
}
