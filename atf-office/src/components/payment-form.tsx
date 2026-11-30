"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, TableWrap } from "./ui";
import { paymentAction } from "@/app/actions";

type Inv = { id: string; number: string; client_id: string; due_date: string | null; total: number; outstanding: number };
export function PaymentForm({ clients, invoices, today }: { clients: { id: string; name: string }[]; invoices: Inv[]; today: string }) {
  const [client, setClient] = useState(invoices.find((i) => i.outstanding > 0)?.client_id ?? clients[0]?.id ?? "");
  const mine = invoices.filter((i) => i.client_id === client && i.outstanding > 0);
  return (
    <ActionForm action={paymentAction} resetOnSuccess className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="取引先"><Select name="client_id" value={client} onChange={(e) => setClient(e.target.value)}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="入金日" required><Input type="date" name="paid_on" defaultValue={today} /></Field>
        <Field label="入金金額（通帳に入った金額）" required><Input name="amount" inputMode="numeric" required /></Field>
        <Field label="備考"><Input name="notes" /></Field>
      </div>
      {mine.length ? (
        <TableWrap><table className="data"><thead><tr><th>請求書</th><th>支払期限</th><th className="num">請求額</th><th className="num">未入金残高</th><th>今回の入金</th><th>振込手数料</th><th>調整（値引き等）</th></tr></thead><tbody>
          {mine.map((i) => <tr key={i.id}><td>{i.number}<input type="hidden" name="invoice_id" value={i.id} /></td><td>{i.due_date}</td><td className="num">¥{i.total.toLocaleString()}</td><td className="num font-bold">¥{i.outstanding.toLocaleString()}</td>
            <td><input name={`amount_${i.id}`} inputMode="numeric" className="h-10 w-28 rounded border border-slate-300 px-2 text-right" aria-label={`${i.number}の入金`} /></td>
            <td><input name={`fee_${i.id}`} inputMode="numeric" className="h-10 w-24 rounded border border-slate-300 px-2 text-right" aria-label={`${i.number}の振込手数料`} /></td>
            <td><input name={`adj_${i.id}`} inputMode="numeric" className="h-10 w-24 rounded border border-slate-300 px-2 text-right" aria-label={`${i.number}の調整`} /></td></tr>)}
        </tbody></table></TableWrap>
      ) : <p className="text-slate-500">この取引先に未入金の請求書はありません。</p>}
      <p className="text-xs text-slate-500">振込手数料・調整額は、先方が差し引いた金額を入金済み扱いにする場合だけ入力します（自動では入金済みにしません）。銀行とは接続していないので、入金は手動で登録します。</p>
      <SubmitButton size="lg" variant="success">入金を登録する</SubmitButton>
    </ActionForm>
  );
}
