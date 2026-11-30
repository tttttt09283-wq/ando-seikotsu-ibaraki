"use client";
import { BulkForm, Check } from "./bulk";
import { Badge, TableWrap } from "./ui";
import { ActionForm } from "./client";
import { decideExpenseAction, classifyExpenseAction } from "@/app/actions";

type Row = { id: string; used_on: string; employee: string; project: string; category_id: string; payee: string; amount_incl: number; amount_excl: number; payment_method: string; approval_status: string; payment_status: string; receipt_url: string; classification: string; reimbursed: boolean };
const ST: Record<string, [string, "orange" | "green" | "gray"]> = { pending: ["未承認", "orange"], approved: ["承認済", "green"], rejected: ["却下", "gray"] };
const PM: Record<string, string> = { company_cash: "会社現金", company_card: "会社カード", bank_transfer: "銀行振込", staff_advance: "スタッフ立替", other: "その他" };

export function ExpensesTable({ rows, categories }: { rows: Row[]; categories: { id: string; name: string; kind: string }[] }) {
  return (
    <BulkForm action={decideExpenseAction} ids={rows.filter((r) => !r.reimbursed).map((r) => r.id)} buttons={[{ label: "選んだ経費を承認", name: "action", value: "approve", variant: "success" }, { label: "却下", name: "action", value: "reject", variant: "secondary" }, { label: "未承認に戻す", name: "action", value: "reopen", variant: "secondary" }]}>
      {(sel) => (
        <TableWrap>
          <table className="data">
            <thead><tr><th><Check checked={sel.all} onChange={sel.toggleAll} label="すべて選ぶ" /></th><th>利用日</th><th>氏名</th><th>現場</th><th>経費科目（区分）</th><th>支払先</th><th className="num">税込</th><th className="num">税抜</th><th>支払方法</th><th>承認</th><th>支払・精算</th><th>領収書</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{!r.reimbursed && <Check checked={sel.checked(r.id)} onChange={() => sel.toggle(r.id)} label={`${r.used_on} ${r.payee}`} />}</td>
                  <td className="whitespace-nowrap">{r.used_on}</td><td>{r.employee}</td><td>{r.project}</td>
                  <td>
                    <ClassifySelect id={r.id} value={r.category_id} categories={categories} disabled={r.reimbursed} />
                    <div className="text-xs text-slate-500">{r.classification === "project_cost" ? "現場原価" : "販管費"}</div>
                  </td>
                  <td>{r.payee}</td><td className="num">¥{r.amount_incl.toLocaleString()}</td><td className="num">¥{r.amount_excl.toLocaleString()}</td>
                  <td>{PM[r.payment_method]}</td>
                  <td><Badge tone={ST[r.approval_status][1]}>{ST[r.approval_status][0]}</Badge></td>
                  <td>{r.payment_method === "staff_advance" ? (r.reimbursed ? <Badge tone="green">精算済</Badge> : <Badge tone="orange">未精算</Badge>) : r.payment_status === "paid" ? "支払済" : <Badge tone="orange">未払</Badge>}</td>
                  <td>{r.receipt_url ? <a href={r.receipt_url} target="_blank" rel="noopener noreferrer" className="text-navy-700 underline">開く</a> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </BulkForm>
  );
}

function ClassifySelect({ id, value, categories, disabled }: { id: string; value: string; categories: { id: string; name: string; kind: string }[]; disabled: boolean }) {
  return (
    <ActionForm action={classifyExpenseAction}>
      <input type="hidden" name="id" value={id} />
      <select name="category_id" defaultValue={value} disabled={disabled} aria-label="経費科目" className="h-9 rounded border border-slate-300 px-1 text-sm" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
        <optgroup label="現場原価">{categories.filter((c) => c.kind === "project_cost").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
        <optgroup label="販管費">{categories.filter((c) => c.kind === "sga").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
      </select>
    </ActionForm>
  );
}
