"use client";
import type { Site } from "@prisma/client";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, Textarea } from "./ui";
import { saveSiteAction } from "@/app/actions";
import { SITE_STATUS } from "@/lib/labels";

export function SiteForm({ site, customers, defaultCustomer }: { site?: Site | null; customers: { id: number; name: string }[]; defaultCustomer?: number }) {
  return (
    <ActionForm action={saveSiteAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {site && <input type="hidden" name="id" value={site.id} />}
      <Field label="現場名" required><Input name="name" defaultValue={site?.name} required /></Field>
      <Field label="取引先" required>
        <Select name="customerId" defaultValue={site?.customerId ?? defaultCustomer ?? ""} required>
          <option value="">選んでください</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="ステータス">
        <Select name="status" defaultValue={site?.status ?? "ACTIVE"}>{Object.entries(SITE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </Field>
      <Field label="現場住所"><Input name="address" defaultValue={site?.address} /></Field>
      <Field label="工事内容"><Input name="description" defaultValue={site?.description} /></Field>
      <Field label="担当者"><Input name="manager" defaultValue={site?.manager} /></Field>
      <Field label="工事開始日"><Input type="date" name="startDate" defaultValue={site?.startDate ?? ""} /></Field>
      <Field label="工事終了予定日"><Input type="date" name="endPlannedDate" defaultValue={site?.endPlannedDate ?? ""} /></Field>
      <Field label="工事完了日"><Input type="date" name="completedDate" defaultValue={site?.completedDate ?? ""} /></Field>
      <Field label="標準人工単価（優先）" hint="空欄なら取引先・会社の標準単価"><Input name="unitPrice" defaultValue={site?.unitPrice ?? ""} inputMode="numeric" /></Field>
      <Field label="契約金額（任意）"><Input name="contractAmount" defaultValue={site?.contractAmount ?? ""} inputMode="numeric" /></Field>
      <Field label="備考" className="sm:col-span-2 lg:col-span-3"><Textarea name="notes" defaultValue={site?.notes} /></Field>
      <div><SubmitButton size="lg">保存する</SubmitButton></div>
    </ActionForm>
  );
}
