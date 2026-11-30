import { notFound } from "next/navigation";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Alert } from "@/components/ui";
import { EmployeeForm, RateForm } from "@/components/master-forms";
import { yen, EMP_TYPE } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StaffDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const d = await withUser(async (tx, u) => {
    const [e] = await tx`select id, name, kana, employment_type, hire_date::text, leave_date::text, status, notes from employees where id = ${id}`;
    const rates = u.canViewSalary ? await tx`select effective_from::text, monthly_salary, daily_wage, manday_rate, overtime_rate, outsource_rate from employee_rate_history where employee_id = ${id} order by effective_from desc` : null;
    return { e, rates };
  });
  if (!d.e) notFound();
  return (
    <div className="space-y-4">
      <PageHeader title={d.e.name} description={EMP_TYPE[d.e.employment_type]} />
      <Card title="基本情報"><EmployeeForm e={d.e} /></Card>
      {d.rates ? (
        <Card title="支給単価（適用開始日ごと）">
          <p className="mb-3 text-sm text-slate-600">単価を変えるときは、新しい適用開始日で追加します。過去の単価は残るので、確定済みの人件費は変わりません。</p>
          {d.rates.length > 0 && <TableWrap><table className="data"><thead><tr><th>適用開始日</th><th className="num">固定給</th><th className="num">日当</th><th className="num">人工単価</th><th className="num">外注単価</th><th className="num">残業単価</th></tr></thead><tbody>{d.rates.map((r) => <tr key={r.effective_from}><td>{r.effective_from}</td><td className="num">{r.monthly_salary === null ? "-" : yen(Number(r.monthly_salary))}</td><td className="num">{r.daily_wage === null ? "-" : yen(Number(r.daily_wage))}</td><td className="num">{r.manday_rate === null ? "-" : yen(Number(r.manday_rate))}</td><td className="num">{r.outsource_rate === null ? "-" : yen(Number(r.outsource_rate))}</td><td className="num">{r.overtime_rate === null ? "-" : yen(Number(r.overtime_rate))}</td></tr>)}</tbody></table></TableWrap>}
          <div className="mt-3"><RateForm employeeId={id} type={d.e.employment_type} /></div>
        </Card>
      ) : <Alert>支給単価は給与の閲覧権限がある人だけが見られます。</Alert>}
    </div>
  );
}
