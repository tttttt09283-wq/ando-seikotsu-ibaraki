"use client";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select, Textarea } from "./ui";
import { saveReportAction } from "@/app/actions";

type Opt = { id: string; name: string };
export function ReportForm({ r, employees, projects, trades }: { r?: Record<string, string> | null; employees: Opt[]; projects: Opt[]; trades: Opt[] }) {
  return (
    <ActionForm action={saveReportAction} resetOnSuccess={!r} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {r && <input type="hidden" name="id" value={r.id} />}
      <Field label="作業日" required><Input type="date" name="work_date" defaultValue={r?.work_date} required /></Field>
      <Field label="氏名" required><Select name="employee_id" defaultValue={r?.employee_id ?? ""} required><option value="">選んでください</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>
      <Field label="現場名" required><Select name="project_id" defaultValue={r?.project_id ?? ""} required><option value="">選んでください</option>{projects.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>
      <Field label="工種"><Select name="trade_id" defaultValue={r?.trade_id ?? ""}><option value="">（なし）</option>{trades.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>
      <Field label="人工数" required><Select name="man_days" defaultValue={r?.man_days ?? "1"}>{["0.5", "1", "1.5", "2", "2.5", "3"].map((v) => <option key={v}>{v}</option>)}</Select></Field>
      <Field label="残業時間"><Input name="overtime_hours" inputMode="decimal" defaultValue={r?.overtime_hours ?? "0"} /></Field>
      <Field label="作業内容" className="sm:col-span-2"><Input name="description" defaultValue={r?.description} /></Field>
      <Field label="備考" className="sm:col-span-2"><Textarea name="notes" defaultValue={r?.notes} className="min-h-11" /></Field>
      <Field label={r ? "修正理由（必須・履歴に残ります）" : "登録理由（例：過去分の登録）"} className="sm:col-span-2"><Input name="reason" required={!!r} /></Field>
      <div className="sm:col-span-2 lg:col-span-4"><SubmitButton size="lg">{r ? "修正する" : "登録する"}</SubmitButton></div>
    </ActionForm>
  );
}
