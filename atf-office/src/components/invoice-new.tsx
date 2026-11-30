"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select } from "./ui";
import { draftInvoiceAction } from "@/app/actions";

export function InvoiceNew({ clients, projects, month }: { clients: { id: string; name: string }[]; projects: { id: string; name: string; client_id: string; contract_type: string; billable: string }[]; month: string }) {
  const [client, setClient] = useState(clients[0]?.id ?? "");
  const mine = projects.filter((p) => p.client_id === client);
  return (
    <ActionForm action={draftInvoiceAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="① 取引先を選ぶ" required><Select name="client_id" value={client} onChange={(e) => setClient(e.target.value)}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="② 対象月を選ぶ" required><Input type="month" name="month" defaultValue={month} /></Field>
      </div>
      <div>
        <span className="mb-1 block text-sm font-bold">③ 対象の現場を選ぶ</span>
        {mine.length ? <ul className="space-y-1">{mine.map((p) => <li key={p.id}><label className="flex items-center gap-2 text-base"><input type="checkbox" name="project_id" value={p.id} defaultChecked className="h-5 w-5" />{p.name}<span className="text-sm text-slate-500">（{p.contract_type === "manday" ? "人工契約" : "請負契約"}・{p.billable}）</span></label></li>)}</ul> : <p className="text-slate-500">この取引先の現場がありません</p>}
      </div>
      <SubmitButton size="lg">④ 人工・請求明細を自動で取り込む（下書き作成）</SubmitButton>
      <p className="text-sm text-slate-600">人工契約は、この月の承認済み日報から「人工数×請求単価」「残業時間×残業単価」を自動で取り込みます。請負契約は、「売上」画面で計上した未請求の金額を取り込みます。すでに請求した日報・売上は取り込みません（二重請求の防止）。</p>
    </ActionForm>
  );
}
