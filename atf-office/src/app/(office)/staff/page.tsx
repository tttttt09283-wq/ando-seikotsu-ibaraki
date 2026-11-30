import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, TableWrap, Badge, LinkButton } from "@/components/ui";
import { MonthPicker } from "@/components/month-picker";
import { pickMonth } from "@/lib/server/month";
import { EMP_TYPE, num, yen } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Staff({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const m = pickMonth((await searchParams).month);
  const d = await withUser(async (tx, u) => {
    const rows = await tx`select e.id, e.name, e.kana, e.employment_type, e.status,
      (select count(distinct work_date) from daily_reports d where d.employee_id = e.id and d.status = 'approved' and d.work_date between ${m.start} and ${m.end})::int as days,
      (select coalesce(sum(man_days),0) from daily_reports d where d.employee_id = e.id and d.status = 'approved' and d.work_date between ${m.start} and ${m.end})::text as md,
      (select coalesce(sum(overtime_hours),0) from daily_reports d where d.employee_id = e.id and d.status = 'approved' and d.work_date between ${m.start} and ${m.end})::text as ot,
      (select coalesce(sum(amount_incl),0) from expenses x where x.employee_id = e.id and x.payment_method = 'staff_advance' and x.used_on between ${m.start} and ${m.end})::bigint as advance,
      (select total from payroll_records r where r.employee_id = e.id and r.month = ${m.start}) as labor
      from employees e order by e.status, e.kana, e.name`;
    return { rows, salary: u.canViewSalary };
  });
  return (
    <div className="space-y-4">
      <PageHeader title="スタッフ" description={`${m.label}の実績（承認済みの日報から集計）`} actions={<LinkButton href="/staff/new">＋ スタッフを登録</LinkButton>} />
      <MonthPicker ym={m.ym} />
      <TableWrap><table className="data"><thead><tr><th>氏名</th><th>形態</th><th>状態</th><th className="num">出勤日数</th><th className="num">人工数</th><th className="num">残業</th><th className="num">立替金</th>{d.salary && <th className="num">人件費（見込）</th>}</tr></thead><tbody>
        {d.rows.map((r) => <tr key={r.id}><td><Link href={`/staff/${r.id}`} className="font-bold text-navy-700 underline">{r.name}</Link></td><td>{EMP_TYPE[r.employment_type]}</td><td>{r.status === "active" ? <Badge tone="green">在籍</Badge> : <Badge>退職</Badge>}</td><td className="num">{r.days}</td><td className="num">{num(r.md)}</td><td className="num">{num(r.ot)}</td><td className="num">{yen(Number(r.advance))}</td>{d.salary && <td className="num">{r.labor === null ? "未計算" : yen(Number(r.labor))}</td>}</tr>)}
      </tbody></table></TableWrap>
      {!d.salary && <p className="text-sm text-slate-500">人件費・単価は、給与の閲覧権限がある人だけに表示されます。</p>}
    </div>
  );
}
