import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, Select, Field, Input, Empty, TableWrap, Badge } from "@/components/ui";
import { ActionForm, SubmitButton, ConfirmAction } from "@/components/client";
import { MonthPicker } from "@/components/month-picker";
import { ExpensesTable } from "@/components/expenses-table";
import { pickMonth } from "@/lib/server/month";
import { options } from "@/lib/server/options";
import { yen, dt } from "@/lib/format";
import { todayJST } from "@/lib/calc/dates";
import { officeExpenseAction, reimburseAction, cancelReimbursementAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Expenses({ searchParams }: { searchParams: Promise<{ month?: string; status?: string }> }) {
  const sp = await searchParams;
  const m = pickMonth(sp.month);
  const d = await withUser(async (tx) => {
    const rows = await tx`select x.id, x.used_on::text, coalesce(e.name,'') as employee, coalesce(p.sheet_label,'') as project, x.category_id, x.payee, x.amount_incl, x.amount_excl, x.payment_method, x.approval_status, x.payment_status, x.receipt_url, x.classification,
        exists (select 1 from reimbursement_items i where i.active_expense_id = x.id) as reimbursed
      from expenses x left join employees e on e.id = x.employee_id left join projects p on p.id = x.project_id
      where x.used_on between ${m.start} and ${m.end} ${sp.status ? tx`and x.approval_status = ${sp.status}` : tx``} order by x.used_on desc`;
    const advances = await tx`select e.id as employee_id, e.name, x.id, x.used_on::text, x.payee, x.amount_incl from expenses x join employees e on e.id = x.employee_id
      where x.payment_method = 'staff_advance' and x.approval_status = 'approved' and x.payment_status = 'unpaid' order by e.name, x.used_on`;
    const reimbursements = await tx`select r.id, r.paid_on::text, r.amount, r.status, e.name from reimbursements r join employees e on e.id = r.employee_id order by r.created_at desc limit 20`;
    return { rows, advances, reimbursements, o: await options(tx) };
  });
  const sum = (f: (r: (typeof d.rows)[number]) => boolean) => d.rows.filter(f).reduce((s, r) => s + Number(r.amount_excl), 0);
  const byEmp = new Map<string, { name: string; items: typeof d.advances }>();
  for (const a of d.advances) byEmp.set(a.employee_id, { name: a.name, items: [...(byEmp.get(a.employee_id)?.items ?? []), a] as never });
  return (
    <div className="space-y-4">
      <PageHeader title="経費・立替" description="現場シートの経費を確認・承認し、「現場原価」と「販管費」に分けます。立替はここで精算します。" />
      <MonthPicker ym={m.ym} extra={<Select name="status" defaultValue={sp.status ?? ""} className="w-36"><option value="">すべて</option><option value="pending">未承認</option><option value="approved">承認済</option><option value="rejected">却下</option></Select>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="未承認" value={`${d.rows.filter((r) => r.approval_status === "pending").length}件`} tone="orange" />
        <Stat label="承認済の現場原価（税抜）" value={yen(sum((r) => r.approval_status === "approved" && r.classification === "project_cost"))} />
        <Stat label="承認済の販管費（税抜）" value={yen(sum((r) => r.approval_status === "approved" && r.classification === "sga"))} />
        <Stat label="未精算の立替" value={yen(d.advances.reduce((s, a) => s + Number(a.amount_incl), 0))} tone={d.advances.length ? "orange" : undefined} href="#reimburse" />
      </div>
      {d.rows.length ? <ExpensesTable rows={d.rows.map((r) => ({ ...r, amount_incl: Number(r.amount_incl), amount_excl: Number(r.amount_excl) })) as never} categories={d.o.categories} /> : <Empty title="この月の経費はありません" />}
      <div id="reimburse">
        <Card title="立替精算（承認済みのスタッフ立替）">
          <p className="mb-3 text-sm text-slate-600">経費は承認した時点で原価・販管費に1回だけ計上します。精算は「お金の支払い」の記録なので、経費が二重に計上されることはありません。1つの立替は1回しか精算できません。</p>
          {!byEmp.size ? <p className="text-emerald-700">未精算の立替はありません。</p> : [...byEmp.entries()].map(([eid, v]) => (
            <ActionForm key={eid} action={reimburseAction} className="mb-4 rounded-xl border border-slate-200 p-3">
              <input type="hidden" name="employee_id" value={eid} />
              <div className="mb-2 font-bold">{v.name}</div>
              <ul className="mb-2 space-y-1 text-sm">{v.items.map((a) => <li key={a.id}><label className="flex items-center gap-2"><input type="checkbox" name="expense_id" value={a.id} defaultChecked className="h-5 w-5" />{a.used_on}　{a.payee}　{yen(Number(a.amount_incl))}</label></li>)}</ul>
              <div className="flex flex-wrap items-end gap-2"><Field label="精算日"><Input type="date" name="paid_on" defaultValue={todayJST()} className="w-44" /></Field><SubmitButton variant="success">選んだ立替を精算済みにする</SubmitButton></div>
            </ActionForm>
          ))}
          {d.reimbursements.length > 0 && <TableWrap><table className="data"><thead><tr><th>精算日</th><th>スタッフ</th><th className="num">金額</th><th>状態</th><th /></tr></thead><tbody>{d.reimbursements.map((r) => <tr key={r.id}><td>{r.paid_on}</td><td>{r.name}</td><td className="num">{yen(Number(r.amount))}</td><td>{r.status === "paid" ? <Badge tone="green">精算済</Badge> : <Badge>取消</Badge>}</td><td>{r.status === "paid" && <ConfirmAction action={cancelReimbursementAction} fields={{ id: r.id }} label="取消" title="精算の取消" needReason />}</td></tr>)}</tbody></table></TableWrap>}
        </Card>
      </div>
      <Card title="本部で経費・販管費を登録（家賃・通信費など）">
        <ActionForm action={officeExpenseAction} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="日付" required><Input type="date" name="used_on" defaultValue={todayJST()} /></Field>
          <Field label="経費科目" required><Select name="category_id" required defaultValue=""><option value="">選んでください</option><optgroup label="販管費">{d.o.categories.filter((c) => c.kind === "sga").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup><optgroup label="現場原価">{d.o.categories.filter((c) => c.kind === "project_cost").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup></Select></Field>
          <Field label="現場（現場原価のとき）"><Select name="project_id" defaultValue=""><option value="">なし</option>{d.o.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Field label="支払先"><Input name="payee" /></Field>
          <Field label="金額（税込）" required><Input name="amount" inputMode="numeric" required /></Field>
          <Field label="消費税"><Select name="tax_rate" defaultValue="10"><option value="10">10%</option><option value="8">8%</option><option value="0">非課税・対象外</option></Select></Field>
          <Field label="支払方法"><Select name="payment_method" defaultValue="bank_transfer"><option value="bank_transfer">銀行振込</option><option value="company_card">会社カード</option><option value="company_cash">会社現金</option><option value="other">その他</option></Select></Field>
          <Field label="備考"><Input name="notes" /></Field>
          <div><SubmitButton>登録する</SubmitButton></div>
        </ActionForm>
      </Card>
      <p className="text-xs text-slate-500">最終更新：{dt(new Date())}</p>
    </div>
  );
}
