import { withUser } from "@/lib/server/session";
import { PageHeader, TableWrap, Alert, Stat, Badge } from "@/components/ui";
import { ActionForm, SubmitButton, ConfirmAction } from "@/components/client";
import { MonthPicker } from "@/components/month-picker";
import { pickMonth } from "@/lib/server/month";
import { yen, num, EMP_TYPE } from "@/lib/format";
import { computePayrollAction, adjustPayrollAction, confirmPayrollAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Payroll({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const m = pickMonth((await searchParams).month);
  const d = await withUser(async (tx, u) => {
    if (!u.canViewSalary) return null;
    const rows = await tx`select r.*, e.name, e.employment_type from payroll_records r join employees e on e.id = r.employee_id where r.month = ${m.start} order by e.kana, e.name`;
    const alloc = await tx`select a.payroll_record_id, coalesce(p.sheet_label, '本部負担') as label, a.amount from payroll_allocations a left join projects p on p.id = a.project_id join payroll_records r on r.id = a.payroll_record_id where r.month = ${m.start}`;
    return { rows, alloc };
  });
  if (!d) return <div><PageHeader title="人件費" /><Alert tone="orange">人件費は、給与の閲覧権限がある人だけが見られます。管理者に権限を依頼してください。</Alert></div>;
  const total = d.rows.reduce((s, r) => s + Number(r.total), 0);
  const hq = d.alloc.filter((a) => a.label === "本部負担").reduce((s, a) => s + Number(a.amount), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="人件費（経営管理用の支給見込）" description="承認済みの日報と支給単価から自動で計算します。正式な給与計算（源泉徴収・社会保険など）ではありません。" />
      <MonthPicker ym={m.ym} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label="人件費合計" value={yen(total)} /><Stat label="現場原価へ配賦" value={yen(total - hq)} /><Stat label="本部負担（販管費）" value={yen(hq)} /><Stat label="対象スタッフ" value={`${d.rows.length}名`} /></div>
      <div className="flex flex-wrap gap-2">
        <ActionForm action={computePayrollAction}><input type="hidden" name="month" value={m.start} /><SubmitButton size="lg">{m.label}の人件費を計算する</SubmitButton></ActionForm>
        {d.rows.some((r) => r.status === "estimate") && <ConfirmAction action={confirmPayrollAction} fields={{ month: m.start }} label="この月の人件費を確定" title="人件費の確定" body="確定すると、あとで単価や日報を変えても、この月の人件費は変わりません（再計算されません）。" size="lg" />}
      </div>
      <Alert>計算式：日当・人工単価・外注＝承認済人工数×支給単価＋残業時間×残業単価＋調整額。固定給は、人工数の割合で現場に配賦し、残り（標準22日に満たない分）は本部負担。配賦の合計は人件費と必ず一致します（二重計上しません）。</Alert>
      <TableWrap><table className="data"><thead><tr><th>スタッフ</th><th>形態</th><th className="num">出勤日数</th><th className="num">人工</th><th className="num">残業</th><th className="num">基本</th><th className="num">残業代</th><th className="num">調整額</th><th className="num">合計</th><th>配賦先</th><th>状態</th></tr></thead><tbody>
        {d.rows.map((r) => (
          <tr key={r.id}><td>{r.name}</td><td>{EMP_TYPE[r.employment_type]}</td><td className="num">{r.work_days}</td><td className="num">{num(r.man_days)}</td><td className="num">{num(r.overtime_hours)}</td><td className="num">{yen(Number(r.base_amount))}</td><td className="num">{yen(Number(r.overtime_amount))}</td>
            <td className="num">{r.status === "estimate" ? <ActionForm action={adjustPayrollAction} className="flex justify-end gap-1"><input type="hidden" name="id" value={r.id} /><input name="adjustment" defaultValue={Number(r.adjustment)} className="h-9 w-24 rounded border border-slate-300 px-2 text-right" aria-label="調整額" /><SubmitButton size="sm" variant="secondary">反映</SubmitButton></ActionForm> : yen(Number(r.adjustment))}</td>
            <td className="num font-bold">{yen(Number(r.total))}</td>
            <td className="text-xs">{d.alloc.filter((a) => a.payroll_record_id === r.id).map((a) => `${a.label} ${yen(Number(a.amount))}`).join("／")}</td>
            <td>{r.status === "confirmed" ? <Badge tone="green">確定</Badge> : <Badge tone="orange">見込</Badge>}</td></tr>
        ))}
      </tbody></table></TableWrap>
    </div>
  );
}
