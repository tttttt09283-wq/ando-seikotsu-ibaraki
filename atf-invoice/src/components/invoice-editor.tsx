"use client";
// 請求書の入力画面（PCでは左に入力・右にプレビュー、スマホでは切り替え）
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUp, ArrowDown, CopyPlus, Trash2, Plus, Eye, Pencil, Save, Send } from "lucide-react";
import { Button, Field, Input, Select, Textarea, Alert, Card } from "./ui";
import { invoiceSchema, type InvoiceInput } from "@/lib/schemas";
import { calcInvoice, yen, type Rounding } from "@/lib/money";
import { calcDueDate } from "@/lib/dates";
import { UNITS } from "@/lib/labels";
import { saveDraftAction, reviseAction } from "@/app/actions";

export interface EditorCustomer { id: number; name: string; honorific: string; contactName: string; closingDay: number; payMonths: number; payDay: number; holidayAdjust: string; defaultUnitPrice: number | null; defaultTaxRate: number }
export interface EditorItemMaster { id: number; name: string; unit: string; unitPrice: number; taxCategory: string }

type FormValues = InvoiceInput & { items: NonNullable<InvoiceInput["items"]> };

export function InvoiceEditor(props: {
  mode: "new" | "draft" | "revise";
  id?: number;
  invoiceNumber?: string | null;
  version?: number;
  initial: FormValues;
  customers: EditorCustomer[];
  banks: { id: number; label: string }[];
  itemMasters: EditorItemMaster[];
  noteTemplates: { id: number; name: string; body: string }[];
  rounding: Rounding;
  defaultUnitPrice: number;
}) {
  const router = useRouter();
  const storageKey = `atf-invoice-draft-${props.id ?? "new"}`;
  const form = useForm<FormValues>({ defaultValues: props.initial, resolver: zodResolver(invoiceSchema) as unknown as Resolver<FormValues> });
  const { register, control, setValue, getValues, handleSubmit, formState } = form;
  const items = useFieldArray({ control, name: "items" });
  const watched = useWatch({ control }) as FormValues;
  const [tab, setTab] = useState<"form" | "preview">("form");
  const [msg, setMsg] = useState<{ tone: "green" | "red" | "orange"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  const [reason, setReason] = useState("");
  const [savedAt, setSavedAt] = useState<string>("");
  const idRef = useRef<number | undefined>(props.id);
  const [restorable, setRestorable] = useState<FormValues | null>(null);

  // 端末に保存された入力途中の内容があれば復元を提案する
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as { at: string; values: FormValues };
        if (JSON.stringify(saved.values) !== JSON.stringify(props.initial)) setRestorable(saved.values);
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(() => {
    const lines = (watched.items ?? []).map((it) => {
      let q = 0;
      try {
        const s = String(it?.quantity ?? "0").normalize("NFKC");
        if (/^\d+(\.\d{1,3})?$/.test(s)) q = Math.round(Number(s) * 1000);
      } catch {}
      return { quantityX1000: q, unitPrice: Number(it?.unitPrice) || 0, taxCategory: it?.taxCategory ?? "T10", isDiscount: !!it?.isDiscount };
    });
    return calcInvoice(lines, { priceMode: watched.priceMode ?? "EXCLUSIVE", rounding: props.rounding });
  }, [watched, props.rounding]);

  // 入力途中の自動保存（端末内）とプレビュー更新
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify({ at: new Date().toISOString(), values: getValues() }));
      } catch {}
      try {
        const res = await fetch("/api/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(getValues()) });
        setPreview(await res.text());
      } catch {}
    }, 700);
    return () => clearTimeout(t);
  }, [watched, getValues, storageKey]);

  // 下書きはサーバーにも自動保存（20秒ごと、変更があり入力が正しい場合）
  useEffect(() => {
    if (props.mode === "revise") return;
    const t = setInterval(async () => {
      if (!form.formState.isDirty || busy) return;
      const v = getValues();
      if (!v.customerId || !v.billToName || !v.items?.length) return;
      const r = await saveDraftAction(idRef.current ?? null, v);
      if (r?.ok) {
        form.reset(v, { keepValues: true });
        setSavedAt(new Date().toLocaleTimeString("ja-JP"));
        if (!idRef.current) {
          idRef.current = r.data as number;
          localStorage.removeItem(storageKey);
          router.replace(`/invoices/${idRef.current}/edit`);
        }
      }
    }, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  const chooseCustomer = (idStr: string) => {
    const c = props.customers.find((x) => x.id === Number(idStr));
    setValue("customerId", c ? c.id : (0 as never), { shouldDirty: true });
    if (!c) return;
    setValue("billToName", c.name, { shouldDirty: true });
    setValue("honorific", c.honorific as "御中", { shouldDirty: true });
    setValue("contactName", c.contactName, { shouldDirty: true });
    const base = getValues("periodEnd") || getValues("issueDate");
    if (base) setValue("dueDate", calcDueDate(base, c), { shouldDirty: true });
  };
  const recalcDue = () => {
    const c = props.customers.find((x) => x.id === Number(getValues("customerId")));
    const base = getValues("periodEnd") || getValues("issueDate");
    if (c && base) setValue("dueDate", calcDueDate(base, c), { shouldDirty: true });
  };
  const customer = props.customers.find((x) => x.id === Number(watched.customerId));

  const blankItem = () => ({ siteName: "", workDateText: "", description: "", quantity: "1", unit: "人工", unitPrice: customer?.defaultUnitPrice ?? props.defaultUnitPrice, taxCategory: (customer?.defaultTaxRate === 8 ? "T8" : "T10") as "T10", isDiscount: false });
  const addMaster = (idStr: string) => {
    const m = props.itemMasters.find((x) => x.id === Number(idStr));
    if (!m) return;
    const isLabor = m.unit === "人工";
    items.append({ ...blankItem(), description: m.name, unit: m.unit, unitPrice: isLabor ? (customer?.defaultUnitPrice ?? m.unitPrice ?? props.defaultUnitPrice) : m.unitPrice, taxCategory: m.taxCategory as "T10" });
  };

  async function save(goConfirm: boolean) {
    setMsg(null);
    setBusy(true);
    try {
      const v = getValues();
      const r = await saveDraftAction(idRef.current ?? null, v);
      if (r?.error) return setMsg({ tone: "red", text: r.error });
      idRef.current = r?.data as number;
      form.reset(v);
      localStorage.removeItem(storageKey);
      setSavedAt(new Date().toLocaleTimeString("ja-JP"));
      if (goConfirm) router.push(`/invoices/${idRef.current}?confirm=1`);
      else {
        setMsg({ tone: "green", text: "下書きを保存しました（請求書番号は発行時に決まります）" });
        if (!props.id) router.replace(`/invoices/${idRef.current}/edit`);
      }
    } finally {
      setBusy(false);
    }
  }
  async function revise() {
    if (!reason.trim()) return setMsg({ tone: "red", text: "修正・再発行の理由を入力してください" });
    setBusy(true);
    setMsg(null);
    try {
      const r = await reviseAction(props.id!, getValues(), reason);
      if (r?.error) return setMsg({ tone: "red", text: r.error });
      localStorage.removeItem(storageKey);
      router.push(`/invoices/${props.id}`);
    } finally {
      setBusy(false);
    }
  }
  const onInvalid = () => setMsg({ tone: "red", text: "入力内容を確認してください（赤字の項目）" });
  const err = formState.errors;

  return (
    <div>
      <div className="mb-3 flex gap-2 lg:hidden">
        <Button type="button" variant={tab === "form" ? "primary" : "secondary"} onClick={() => setTab("form")}><Pencil size={16} />入力</Button>
        <Button type="button" variant={tab === "preview" ? "primary" : "secondary"} onClick={() => setTab("preview")}><Eye size={16} />プレビュー</Button>
      </div>
      {restorable && (
        <Alert tone="orange" className="mb-3">
          前回の入力途中の内容が残っています。
          <Button type="button" size="sm" variant="secondary" className="ml-2" onClick={() => { form.reset(restorable, { keepDefaultValues: true }); setRestorable(null); }}>復元する</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { localStorage.removeItem(storageKey); setRestorable(null); }}>破棄する</Button>
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <form className={`space-y-4 ${tab === "preview" ? "hidden lg:block" : ""}`} onSubmit={handleSubmit(() => save(true), onInvalid)}>
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <Card title="請求先・基本情報">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="請求先（取引先）" required error={err.customerId?.message}>
                <Select value={watched.customerId || ""} onChange={(e) => chooseCustomer(e.target.value)} disabled={props.mode === "revise"}>
                  <option value="">選んでください</option>
                  {props.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <Field label="請求書に表示する宛名" required error={err.billToName?.message}><Input {...register("billToName")} /></Field>
                <Field label="敬称"><Select {...register("honorific")} className="w-24"><option>御中</option><option>様</option><option value="">なし</option></Select></Field>
              </div>
              <Field label="担当者名（任意）"><Input {...register("contactName")} /></Field>
              <Field label="件名"><Input {...register("subject")} placeholder="例：11月分 工事代金" /></Field>
              <Field label="請求日" required error={err.issueDate?.message}><Input type="date" readOnly={props.mode === "revise"} {...register("issueDate", { onChange: recalcDue })} /></Field>
              <Field label="請求書番号"><Input value={props.invoiceNumber ? `${props.invoiceNumber}${props.mode === "revise" ? `（第${(props.version ?? 1) + 1}版として再発行）` : ""}` : "発行時に自動で採番します"} disabled /></Field>
              <Field label="対象期間（開始）"><Input type="date" {...register("periodStart")} /></Field>
              <Field label="対象期間（終了）"><Input type="date" {...register("periodEnd", { onChange: recalcDue })} /></Field>
              <Field label="支払期限" hint={customer ? "取引先の支払条件から自動計算（変更もできます）" : undefined} error={err.dueDate?.message}><Input type="date" {...register("dueDate")} /></Field>
              <Field label="支払方法"><Input {...register("paymentMethodText")} /></Field>
              <Field label="振込先">
                <Select {...register("bankAccountId", { setValueAs: (v) => (v ? Number(v) : null) })}>
                  <option value="">（表示しない）</option>
                  {props.banks.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </Select>
              </Field>
              <Field label="発行担当者"><Input {...register("issuerName")} /></Field>
              <Field label="金額の入力方法">
                <Select {...register("priceMode")}><option value="EXCLUSIVE">税抜で入力（消費税を加算）</option><option value="INCLUSIVE">税込で入力（消費税を内税計算）</option></Select>
              </Field>
            </div>
          </Card>
          <Card
            title={`明細（${items.fields.length}行）`}
            actions={
              <div className="flex flex-wrap gap-2">
                <Select className="h-9 w-44 text-sm" value="" onChange={(e) => { addMaster(e.target.value); e.target.value = ""; }} aria-label="品目から追加">
                  <option value="">品目から追加…</option>
                  {props.itemMasters.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
                <Button type="button" size="sm" variant="secondary" onClick={() => items.append(blankItem())}><Plus size={16} />行を追加</Button>
                <Button type="button" size="sm" variant="secondary" onClick={() => items.append({ ...blankItem(), description: "値引き", unit: "式", unitPrice: 0, isDiscount: true })}>値引き行</Button>
              </div>
            }
          >
            {err.items?.message && <Alert tone="red" className="mb-2">{err.items.message}</Alert>}
            <div className="space-y-3">
              {items.fields.map((f, i) => {
                const ie = err.items?.[i];
                const isDisc = !!watched.items?.[i]?.isDiscount;
                return (
                  <div key={f.id} className={`rounded-lg border p-3 ${isDisc ? "border-red-200 bg-red-50/40" : "border-slate-200"}`}>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-sm font-bold text-navy-700">No.{i + 1}{isDisc && "（値引き）"}</span>
                      <div className="flex gap-1">
                        <Button type="button" size="sm" variant="ghost" aria-label="上へ" disabled={i === 0} onClick={() => items.move(i, i - 1)}><ArrowUp size={16} /></Button>
                        <Button type="button" size="sm" variant="ghost" aria-label="下へ" disabled={i === items.fields.length - 1} onClick={() => items.move(i, i + 1)}><ArrowDown size={16} /></Button>
                        <Button type="button" size="sm" variant="ghost" aria-label="複製" onClick={() => items.insert(i + 1, { ...getValues(`items.${i}`) })}><CopyPlus size={16} /></Button>
                        <Button type="button" size="sm" variant="ghost" aria-label="削除" onClick={() => items.remove(i)}><Trash2 size={16} className="text-red-600" /></Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                      <Field label="品目・作業内容" className="col-span-2 sm:col-span-3" error={ie?.description?.message}><Input {...register(`items.${i}.description`)} /></Field>
                      <Field label="現場名" className="col-span-2 sm:col-span-2"><Input {...register(`items.${i}.siteName`)} /></Field>
                      <Field label="作業日"><Input {...register(`items.${i}.workDateText`)} placeholder="11/1・2" /></Field>
                      <Field label="数量" error={ie?.quantity?.message}><Input inputMode="decimal" {...register(`items.${i}.quantity`)} disabled={isDisc} /></Field>
                      <Field label="単位"><Select {...register(`items.${i}.unit`)} disabled={isDisc}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
                      <Field label={isDisc ? "値引き額" : "単価"} error={ie?.unitPrice?.message}><Input inputMode="numeric" {...register(`items.${i}.unitPrice`)} /></Field>
                      <Field label="税区分"><Select {...register(`items.${i}.taxCategory`)}><option value="T10">10%</option><option value="T8">8%</option><option value="EXEMPT">非課税</option><option value="NONTAX">不課税</option></Select></Field>
                      <div className="col-span-2 flex items-end justify-end text-lg font-bold tabular text-navy-700">{yen(totals.lineAmounts[i] ?? 0)}</div>
                    </div>
                  </div>
                );
              })}
              {!items.fields.length && <p className="py-4 text-center text-sm text-slate-500">「行を追加」または「品目から追加」で明細を入れてください。</p>}
            </div>
          </Card>
          <Card title="備考">
            {props.noteTemplates.length > 0 && (
              <Select className="mb-2 h-9 text-sm" value="" onChange={(e) => { const t = props.noteTemplates.find((x) => x.id === Number(e.target.value)); if (t) setValue("notes", (getValues("notes") ? getValues("notes") + "\n" : "") + t.body, { shouldDirty: true }); }} aria-label="備考テンプレート">
                <option value="">テンプレートから挿入…</option>
                {props.noteTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            )}
            <Textarea {...register("notes")} />
          </Card>
          <Card title="合計（リアルタイム計算）">
            <dl className="grid grid-cols-2 gap-1 text-sm tabular">
              <dt>税抜小計</dt><dd className="text-right">{yen(totals.subtotal)}</dd>
              {totals.discountTotal > 0 && <><dt>値引き</dt><dd className="text-right text-red-700">-{yen(totals.discountTotal)}</dd></>}
              {totals.breakdown.map((b) => (
                <div key={b.taxCategory} className="contents">
                  <dt className="text-slate-600">{b.taxCategory === "EXEMPT" ? "非課税対象" : b.taxCategory === "NONTAX" ? "不課税対象" : `${b.rate}%対象（税抜）／消費税`}</dt>
                  <dd className="text-right text-slate-600">{yen(b.base)}{b.rate ? `／${yen(b.tax)}` : ""}</dd>
                </div>
              ))}
              <dt className="text-lg font-bold">税込合計</dt><dd className="text-right text-2xl font-bold text-navy-700">{yen(totals.total)}</dd>
            </dl>
            <p className="mt-2 text-xs text-slate-500">消費税は税率ごとに合計してから1回だけ端数処理しています。保存時にサーバーでも同じ計算で再確認します。</p>
          </Card>
          <div className="sticky bottom-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur lg:bottom-2">
            {props.mode === "revise" ? (
              <>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="修正・再発行の理由（必須）" className="min-w-60 flex-1" />
                <Button type="button" variant="warning" disabled={busy} onClick={handleSubmit(revise, onInvalid)}><Send size={18} />修正して再発行（新しい版）</Button>
              </>
            ) : (
              <>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => save(false)}><Save size={18} />下書き保存</Button>
                <Button type="submit" disabled={busy}><Send size={18} />確認画面へ進む</Button>
                <span className="text-xs text-slate-500">{savedAt ? `保存：${savedAt}` : "入力途中の内容はこの端末に自動保存されます"}</span>
              </>
            )}
          </div>
        </form>
        <div className={`${tab === "form" ? "hidden lg:block" : ""}`}>
          <div className="sticky top-4">
            <div className="mb-1 text-sm font-bold text-slate-600">プレビュー（A4）</div>
            <iframe title="請求書プレビュー" srcDoc={preview} sandbox="allow-same-origin" className="h-[80vh] w-full rounded-xl border border-slate-300 bg-white shadow-inner" />
          </div>
        </div>
      </div>
    </div>
  );
}
