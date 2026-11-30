"use client";
import { useState } from "react";
import { ActionForm, SubmitButton, Modal } from "./client";
import { Field, Input, Select, Textarea, Button, TableWrap, Badge } from "./ui";
import * as A from "@/app/actions";
import { BankAccountForm } from "./settings-forms";
import type { BankAccount, ItemMaster, TextTemplate } from "@prisma/client";
import { yen, taxLabel } from "@/lib/money";
import { UNITS } from "@/lib/labels";

export function BankList({ banks }: { banks: BankAccount[] }) {
  const [edit, setEdit] = useState<BankAccount | null | "new">(null);
  return (
    <div className="space-y-2">
      <TableWrap>
        <table className="data">
          <thead><tr><th>金融機関</th><th>支店</th><th>種別・番号</th><th>名義</th><th>状態</th><th /></tr></thead>
          <tbody>
            {banks.map((b) => (
              <tr key={b.id} className={b.active ? "" : "text-slate-400"}>
                <td>{b.bankName}{b.isDefault && <Badge tone="navy" className="ml-1">標準</Badge>}</td><td>{b.branchName} {b.branchCode}</td><td>{b.accountType} {b.accountNumber}</td><td>{b.accountHolder}</td>
                <td>{b.active ? "使用中" : "使用停止"}</td>
                <td className="whitespace-nowrap"><Button size="sm" variant="ghost" onClick={() => setEdit(b)}>編集</Button><ActionForm action={A.toggleBankAccountAction} className="inline"><input type="hidden" name="id" value={b.id} /><SubmitButton size="sm" variant="ghost">{b.active ? "使用停止" : "使用再開"}</SubmitButton></ActionForm></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <Button variant="secondary" onClick={() => setEdit("new")}>＋ 振込先を追加</Button>
      <p className="text-xs text-slate-500">振込先は削除せず「使用停止」にします（過去の請求書には発行時点の振込先が保存されています）。</p>
      {edit && <Modal title={edit === "new" ? "振込先の追加" : "振込先の編集"} onClose={() => setEdit(null)} wide><BankAccountForm b={edit === "new" ? null : edit} /></Modal>}
    </div>
  );
}

export function ItemMasterList({ items }: { items: ItemMaster[] }) {
  const [edit, setEdit] = useState<ItemMaster | null | "new">(null);
  const it = edit && edit !== "new" ? edit : null;
  return (
    <div className="space-y-2">
      <TableWrap>
        <table className="data">
          <thead><tr><th>品目名</th><th>単位</th><th className="num">単価</th><th>税区分</th><th>状態</th><th /></tr></thead>
          <tbody>{items.map((i) => <tr key={i.id} className={i.active ? "" : "text-slate-400"}><td>{i.name}</td><td>{i.unit}</td><td className="num">{i.unitPrice ? yen(i.unitPrice) : "-"}</td><td>{taxLabel(i.taxCategory)}</td><td>{i.active ? "使用中" : "非表示"}</td><td className="whitespace-nowrap"><Button size="sm" variant="ghost" onClick={() => setEdit(i)}>編集</Button><ActionForm action={A.toggleItemMasterAction} className="inline"><input type="hidden" name="id" value={i.id} /><SubmitButton size="sm" variant="ghost">{i.active ? "非表示" : "表示"}</SubmitButton></ActionForm></td></tr>)}</tbody>
        </table>
      </TableWrap>
      <Button variant="secondary" onClick={() => setEdit("new")}>＋ 品目を追加</Button>
      {edit && (
        <Modal title={it ? "品目の編集" : "品目の追加"} onClose={() => setEdit(null)}>
          <ActionForm action={A.saveItemMasterAction} onDone={() => setEdit(null)} className="grid gap-3">
            {it && <input type="hidden" name="id" value={it.id} />}
            <Field label="品目名" required><Input name="name" defaultValue={it?.name} required /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="単位"><Select name="unit" defaultValue={it?.unit ?? "式"}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
              <Field label="単価（円）"><Input name="unitPrice" defaultValue={it?.unitPrice ?? 0} inputMode="numeric" /></Field>
              <Field label="税区分"><Select name="taxCategory" defaultValue={it?.taxCategory ?? "T10"}><option value="T10">10%</option><option value="T8">8%</option><option value="EXEMPT">非課税</option><option value="NONTAX">不課税</option></Select></Field>
            </div>
            <SubmitButton>保存する</SubmitButton>
          </ActionForm>
        </Modal>
      )}
    </div>
  );
}

const KINDS: Record<string, string> = { NOTES: "請求書の備考", SEND_LINE: "送付文（LINE）", SEND_MAIL: "送付文（メール）", REMIND_LINE: "入金確認依頼（LINE）", REMIND_MAIL: "入金確認依頼（メール）" };
export function TemplateList({ templates }: { templates: TextTemplate[] }) {
  const [edit, setEdit] = useState<TextTemplate | null | "new">(null);
  const t = edit && edit !== "new" ? edit : null;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-slate-100 text-sm">
        {templates.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-2"><span><Badge>{KINDS[x.kind]}</Badge> {x.name}</span><span><Button size="sm" variant="ghost" onClick={() => setEdit(x)}>編集</Button><ActionForm action={A.deleteTemplateAction} className="inline"><input type="hidden" name="id" value={x.id} /><SubmitButton size="sm" variant="ghost">削除</SubmitButton></ActionForm></span></li>)}
        {!templates.length && <li className="py-2 text-slate-500">登録されていません（標準の文章を使います）</li>}
      </ul>
      <Button variant="secondary" onClick={() => setEdit("new")}>＋ 文例を追加</Button>
      <p className="text-xs text-slate-500">使える差し込み：{"{{取引先}} {{担当者}} {{会社名}} {{月}} {{請求日}} {{請求書番号}} {{請求金額}} {{未入金額}} {{支払期限}}"}。各種類の最初の文例が自動作成に使われます。</p>
      {edit && (
        <Modal title="文例" onClose={() => setEdit(null)} wide>
          <ActionForm action={A.saveTemplateAction} onDone={() => setEdit(null)} className="grid gap-3">
            {t && <input type="hidden" name="id" value={t.id} />}
            <div className="grid grid-cols-2 gap-2">
              <Field label="種類"><Select name="kind" defaultValue={t?.kind ?? "NOTES"}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="名前" required><Input name="name" defaultValue={t?.name} required /></Field>
            </div>
            <Field label="本文"><Textarea name="body" defaultValue={t?.body} className="min-h-60" /></Field>
            <SubmitButton>保存する</SubmitButton>
          </ActionForm>
        </Modal>
      )}
    </div>
  );
}

export function TargetForm({ year, values }: { year: number; values: Record<number, number> }) {
  return (
    <ActionForm action={A.saveTargetsAction} className="space-y-3">
      <input type="hidden" name="year" value={year} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        <Field label={`${year}年 年間目標`}><Input name="m0" defaultValue={values[0] ?? ""} inputMode="numeric" /></Field>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <Field key={m} label={`${m}月`}><Input name={`m${m}`} defaultValue={values[m] ?? ""} inputMode="numeric" /></Field>)}
      </div>
      <p className="text-xs text-slate-500">空欄の月は目標なし。金額は税込の請求額と比較します（売上分析で税抜表示にした場合も同じ目標額と比べます）。</p>
      <SubmitButton>保存する</SubmitButton>
    </ActionForm>
  );
}
