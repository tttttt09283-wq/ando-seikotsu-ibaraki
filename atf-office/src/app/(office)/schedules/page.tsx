import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Field, Input, Select, TableWrap } from "@/components/ui";
import { ActionForm, SubmitButton, ConfirmAction } from "@/components/client";
import { options } from "@/lib/server/options";
import { todayJST, addDays } from "@/lib/calc/dates";
import { saveScheduleAction, deleteScheduleAction, pushSchedulesAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Schedules() {
  const d = await withUser(async (tx) => ({
    rows: await tx`select s.id, s.work_date::text, p.sheet_label, s.meet_time, s.address, s.staff_names, s.description, s.caution from work_schedules s join projects p on p.id = s.project_id where s.work_date >= ${addDays(todayJST(), -7)} order by s.work_date, s.meet_time`,
    o: await options(tx),
  }));
  return (
    <div className="space-y-4">
      <PageHeader title="現場予定" description="ここで登録した予定を、現場シートの「現場予定」タブに反映します（現場スタッフは閲覧のみ）。" actions={<ActionForm action={pushSchedulesAction}><SubmitButton size="lg">現場シートに反映</SubmitButton></ActionForm>} />
      <Card title="予定を追加">
        <ActionForm action={saveScheduleAction} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="作業日" required><Input type="date" name="work_date" defaultValue={addDays(todayJST(), 1)} required /></Field>
          <Field label="現場" required><Select name="project_id" required defaultValue=""><option value="">選んでください</option>{d.o.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="集合時間"><Input name="meet_time" placeholder="8:00" /></Field>
          <Field label="現場住所" hint="空欄なら現場の住所"><Input name="address" /></Field>
          <div className="sm:col-span-2"><span className="mb-1 block text-sm font-bold">担当スタッフ</span><div className="flex flex-wrap gap-3">{d.o.employees.map((e) => <label key={e.id} className="flex items-center gap-1"><input type="checkbox" name="staff" value={e.name} className="h-5 w-5" />{e.name}</label>)}</div></div>
          <Field label="作業内容"><Input name="description" /></Field>
          <Field label="注意事項"><Input name="caution" /></Field>
          <div><SubmitButton>追加する</SubmitButton></div>
        </ActionForm>
      </Card>
      <TableWrap><table className="data"><thead><tr><th>作業日</th><th>現場</th><th>集合</th><th>住所</th><th>担当</th><th>作業内容</th><th>注意事項</th><th /></tr></thead><tbody>
        {d.rows.map((r) => <tr key={r.id}><td>{r.work_date}</td><td>{r.sheet_label}</td><td>{r.meet_time}</td><td>{r.address}</td><td>{r.staff_names}</td><td>{r.description}</td><td>{r.caution}</td><td><ConfirmAction action={deleteScheduleAction} fields={{ id: r.id }} label="削除" title="予定の削除" body="削除したあと「現場シートに反映」を押すと、シートからも消えます。" danger /></td></tr>)}
      </tbody></table></TableWrap>
    </div>
  );
}
