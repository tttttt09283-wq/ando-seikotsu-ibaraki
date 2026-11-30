"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, Textarea } from "./ui";
import * as A from "@/app/actions";

type R = Record<string, unknown> | null | undefined;
const v = (r: R, k: string) => (r?.[k] === null || r?.[k] === undefined ? "" : String(r[k]));

export function EmployeeForm({ e }: { e?: R }) {
  return (
    <ActionForm action={A.saveEmployeeAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {e && <input type="hidden" name="id" value={v(e, "id")} />}
      <Field label="氏名" required hint="現場シートのプルダウンにこの名前で表示されます"><Input name="name" defaultValue={v(e, "name")} required /></Field>
      <Field label="フリガナ"><Input name="kana" defaultValue={v(e, "kana")} /></Field>
      <Field label="雇用・契約形態" required><Select name="employment_type" defaultValue={v(e, "employment_type") || "manday"}><option value="manday">人工単価</option><option value="daily">日当</option><option value="monthly">固定給（月給）</option><option value="outsource">外注</option></Select></Field>
      <Field label="入社日"><Input type="date" name="hire_date" defaultValue={v(e, "hire_date")} /></Field>
      <Field label="退職日"><Input type="date" name="leave_date" defaultValue={v(e, "leave_date")} /></Field>
      <Field label="在籍状況"><Select name="status" defaultValue={v(e, "status") || "active"}><option value="active">在籍</option><option value="inactive">退職・停止（現場シートに出さない）</option></Select></Field>
      <Field label="備考" className="sm:col-span-2 lg:col-span-3"><Textarea name="notes" defaultValue={v(e, "notes")} className="min-h-11" /></Field>
      <div><SubmitButton size="lg">保存する</SubmitButton></div>
    </ActionForm>
  );
}

export function RateForm({ employeeId, type }: { employeeId: string; type: string }) {
  return (
    <ActionForm action={A.saveEmployeeRateAction} resetOnSuccess className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 lg:items-end">
      <input type="hidden" name="employee_id" value={employeeId} />
      <Field label="適用開始日" required><Input type="date" name="effective_from" required /></Field>
      {type === "monthly" && <Field label="固定給（月額）"><Input name="monthly_salary" inputMode="numeric" /></Field>}
      {type === "daily" && <Field label="日当"><Input name="daily_wage" inputMode="numeric" /></Field>}
      {type === "manday" && <Field label="人工単価（支給）"><Input name="manday_rate" inputMode="numeric" /></Field>}
      {type === "outsource" && <Field label="外注単価"><Input name="outsource_rate" inputMode="numeric" /></Field>}
      <Field label="残業単価（1時間）"><Input name="overtime_rate" inputMode="numeric" /></Field>
      <SubmitButton>単価を保存</SubmitButton>
    </ActionForm>
  );
}

export function ProjectForm({ p, clients, trades, rate }: { p?: R; clients: { id: string; name: string }[]; trades: { id: string; name: string }[]; rate?: R }) {
  const [type, setType] = useState(v(p, "contract_type") || "manday");
  return (
    <ActionForm action={A.saveProjectAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {p && <input type="hidden" name="id" value={v(p, "id")} />}
      <Field label="取引先" required><Select name="client_id" defaultValue={v(p, "client_id")} required><option value="">選んでください</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <Field label="物件名（現場名）" required><Input name="name" defaultValue={v(p, "name")} required /></Field>
      <Field label="事業番号（指定がある場合）"><Input name="business_no" defaultValue={v(p, "business_no")} /></Field>
      <Field label="現場シートでの表示名" hint="空欄なら物件名。同じ名前の現場があると自動で取引先名を付けて区別します"><Input name="sheet_label" defaultValue={v(p, "sheet_label")} /></Field>
      <Field label="現場住所"><Input name="address" defaultValue={v(p, "address")} /></Field>
      <Field label="工種"><Select name="trade_id" defaultValue={v(p, "trade_id")}><option value="">（なし）</option>{trades.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
      <Field label="現場責任者"><Input name="manager" defaultValue={v(p, "manager")} /></Field>
      <Field label="開始日"><Input type="date" name="start_date" defaultValue={v(p, "start_date")} /></Field>
      <Field label="完了予定日"><Input type="date" name="end_planned_date" defaultValue={v(p, "end_planned_date")} /></Field>
      <Field label="完了日"><Input type="date" name="completed_date" defaultValue={v(p, "completed_date")} /></Field>
      <Field label="ステータス"><Select name="status" defaultValue={v(p, "status") || "active"}><option value="planned">予定</option><option value="active">稼働中</option><option value="paused">一時停止</option><option value="done">完了</option><option value="billed">請求済</option></Select></Field>
      <Field label="契約形態" required><Select name="contract_type" value={type} onChange={(e) => setType(e.target.value)}><option value="manday">人工契約</option><option value="lump">請負契約</option></Select></Field>
      {type === "manday" ? (
        <>
          <Field label="請求人工単価（税抜）" hint="変更するときは適用開始日も入れます"><Input name="bill_manday_rate" inputMode="numeric" defaultValue={v(rate, "bill_manday_rate")} /></Field>
          <Field label="請求残業単価（1時間）"><Input name="bill_overtime_rate" inputMode="numeric" defaultValue={v(rate, "bill_overtime_rate")} /></Field>
          <Field label="単価の適用開始日"><Input type="date" name="rate_from" defaultValue={v(rate, "effective_from")} /></Field>
        </>
      ) : <Field label="請負金額（税抜）" required><Input name="contract_amount" inputMode="numeric" defaultValue={v(p, "contract_amount")} /></Field>}
      <Field label="予算原価"><Input name="budget_cost" inputMode="numeric" defaultValue={v(p, "budget_cost")} /></Field>
      <Field label="備考" className="sm:col-span-2 lg:col-span-3"><Textarea name="notes" defaultValue={v(p, "notes")} className="min-h-11" /></Field>
      <div><SubmitButton size="lg">保存する</SubmitButton></div>
    </ActionForm>
  );
}

export function ClientForm({ c }: { c?: R }) {
  return (
    <ActionForm action={A.saveClientAction} resetOnSuccess={!c} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {c && <input type="hidden" name="id" value={v(c, "id")} />}
      <Field label="取引先名" required><Input name="name" defaultValue={v(c, "name")} required /></Field>
      <Field label="フリガナ"><Input name="kana" defaultValue={v(c, "kana")} /></Field>
      <Field label="敬称"><Select name="honorific" defaultValue={v(c, "honorific") || "御中"}><option>御中</option><option>様</option></Select></Field>
      <Field label="住所"><Input name="address" defaultValue={v(c, "address")} /></Field>
      <Field label="締め日"><Select name="closing_day" defaultValue={v(c, "closing_day") || "31"}>{[5, 10, 15, 20, 25].map((d) => <option key={d} value={d}>{d}日締め</option>)}<option value="31">月末締め</option></Select></Field>
      <Field label="支払月"><Select name="pay_months" defaultValue={v(c, "pay_months") || "1"}><option value="0">当月</option><option value="1">翌月</option><option value="2">翌々月</option></Select></Field>
      <Field label="支払日"><Select name="pay_day" defaultValue={v(c, "pay_day") || "31"}>{[5, 10, 15, 20, 25].map((d) => <option key={d} value={d}>{d}日</option>)}<option value="31">末日</option></Select></Field>
      <Field label="状態"><Select name="status" defaultValue={v(c, "status") || "active"}><option value="active">取引中</option><option value="inactive">取引停止</option></Select></Field>
      <div><SubmitButton>{c ? "保存" : "追加する"}</SubmitButton></div>
    </ActionForm>
  );
}
