"use client";
import { ActionForm, SubmitButton } from "./client";
import { Field, Input, Select } from "./ui";
import * as A from "@/app/actions";

type R = Record<string, unknown>;
const v = (r: R | undefined, k: string) => (r?.[k] === null || r?.[k] === undefined ? "" : String(r[k]));

export function CompanyForm({ c }: { c: R }) {
  return (
    <ActionForm action={A.saveCompanyAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {[["company_name", "会社名"], ["trade_name", "屋号（請求書の表示名）"], ["representative", "代表者"], ["issuer_name", "発行者（請求書）"], ["postal_code", "郵便番号"], ["address", "住所"], ["phone", "電話番号"], ["invoice_reg_no", "適格請求書発行事業者 登録番号（T＋13桁・未登録なら空欄）"], ["bank_name", "振込先 金融機関"], ["bank_branch", "支店"], ["bank_account_type", "口座種別"], ["bank_account_number", "口座番号"], ["bank_account_holder", "口座名義"], ["invoice_prefix", "請求書番号の頭文字（任意）"]].map(([k, l]) => <Field key={k} label={l}><Input name={k} defaultValue={v(c, k)} /></Field>)}
      <Field label="消費税の端数処理"><Select name="tax_rounding" defaultValue={v(c, "tax_rounding")}><option value="ROUND">四捨五入</option><option value="FLOOR">切り捨て</option><option value="CEIL">切り上げ</option></Select></Field>
      <Field label="管理開始日"><Input type="date" name="management_start" defaultValue={v(c, "management_start")} /></Field>
      <Field label="現預金の期首残高"><Input name="opening_cash" inputMode="numeric" defaultValue={v(c, "opening_cash")} /></Field>
      <Field label="期首残高の日付"><Input type="date" name="opening_cash_date" defaultValue={v(c, "opening_cash_date")} /></Field>
      <div className="sm:col-span-2 lg:col-span-3"><SubmitButton size="lg">保存する</SubmitButton></div>
    </ActionForm>
  );
}

export function UserForm({ u }: { u?: R }) {
  return (
    <ActionForm action={A.saveUserAction} resetOnSuccess={!u} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
      {u && <input type="hidden" name="id" value={v(u, "id")} />}
      <Field label="名前"><Input name="display_name" defaultValue={v(u, "display_name")} /></Field>
      {!u && <Field label="メールアドレス"><Input type="email" name="email" required /></Field>}
      {!u && <Field label="初期パスワード（10文字以上）"><Input type="password" name="password" required /></Field>}
      <Field label="権限"><Select name="role" defaultValue={v(u, "role") || "accountant"}><option value="accountant">経理担当</option><option value="admin">管理者</option></Select></Field>
      <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="can_view_salary" defaultChecked={u ? Boolean(u.can_view_salary) : false} className="h-5 w-5" />給与情報を見られる</label>
      {u && <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="active" defaultChecked={Boolean(u.active)} className="h-5 w-5" />利用中</label>}
      <SubmitButton>{u ? "保存" : "利用者を追加"}</SubmitButton>
    </ActionForm>
  );
}

export function SimpleMasterForm({ kind }: { kind: "trade" | "category" }) {
  return (
    <ActionForm action={A.saveSimpleMasterAction} resetOnSuccess className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="kind" value={kind} />
      <Field label={kind === "trade" ? "工種" : "経費科目"}><Input name="name" /></Field>
      {kind === "category" && <>
        <Field label="区分"><Select name="cat_kind" defaultValue="sga"><option value="project_cost">現場原価</option><option value="sga">販管費</option></Select></Field>
        <Field label="原価の種類（現場原価のとき）"><Select name="cost_type" defaultValue=""><option value="">-</option><option value="material">材料費</option><option value="outsource">外注費</option><option value="highway">高速代</option><option value="parking">駐車場代</option><option value="transport">現場交通費</option><option value="tools">現場専用工具費</option><option value="other_direct">その他直接経費</option></Select></Field>
      </>}
      <SubmitButton variant="secondary">追加</SubmitButton>
    </ActionForm>
  );
}
