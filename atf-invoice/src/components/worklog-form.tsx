"use client";
// 日報入力（30秒で入力できるよう、よく使う項目だけを最初に表示する）
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, ChevronDown, ChevronUp, CalendarPlus, X } from "lucide-react";
import { Button, Field, Input, Select, Textarea, Alert } from "./ui";
import { Modal } from "./client";
import { createWorkLogsAction, updateWorkLogAction } from "@/app/actions";
import { lineAmount, parseQuantity, yen, qtyString } from "@/lib/money";
import { addDays } from "@/lib/dates";

export interface WLCustomer { id: number; name: string; defaultUnitPrice: number | null; defaultTaxRate: number }
export interface WLSite { id: number; name: string; customerId: number; unitPrice: number | null }
export interface WLValues {
  workDate: string;
  customerId: number | "";
  siteId: number | "";
  description: string;
  manDays: string;
  unitPrice: string;
  workHours: string;
  transport: string;
  highway: string;
  parking: string;
  material: string;
  other: string;
  otherLabel: string;
  taxCategory: string;
  notes: string;
}

const num = (s: string) => {
  const v = Number(String(s).normalize("NFKC").replace(/[,¥円\s]/g, ""));
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
};

export function WorkLogForm(props: {
  mode: "new" | "edit";
  id?: number;
  billingStatus?: string;
  initial: WLValues;
  customers: WLCustomer[];
  sites: WLSite[];
  defaultUnitPrice: number;
  lastLog: WLValues | null;
  recentCustomerIds: number[];
  recentSiteIds: number[];
  descriptions: string[];
  today: string;
}) {
  const router = useRouter();
  const [v, setV] = useState<WLValues>(props.initial);
  const [dates, setDates] = useState<string[]>([props.initial.workDate]);
  const [multi, setMulti] = useState(false);
  const [newSite, setNewSite] = useState("");
  const [more, setMore] = useState(props.mode === "edit");
  const [msg, setMsg] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");
  const set = (k: keyof WLValues, val: string | number) => setV((p) => ({ ...p, [k]: val }));

  const sortedCustomers = useMemo(() => {
    const rank = (id: number) => { const i = props.recentCustomerIds.indexOf(id); return i < 0 ? 999 : i; };
    return [...props.customers].sort((a, b) => rank(a.id) - rank(b.id));
  }, [props.customers, props.recentCustomerIds]);
  const sitesForCustomer = useMemo(() => {
    const rank = (id: number) => { const i = props.recentSiteIds.indexOf(id); return i < 0 ? 999 : i; };
    return props.sites.filter((s) => s.customerId === v.customerId).sort((a, b) => rank(a.id) - rank(b.id));
  }, [props.sites, v.customerId, props.recentSiteIds]);

  const priceFor = (customerId: number | "", siteId: number | "") => {
    const site = props.sites.find((s) => s.id === siteId);
    const cust = props.customers.find((c) => c.id === customerId);
    return site?.unitPrice ?? cust?.defaultUnitPrice ?? props.defaultUnitPrice;
  };
  const chooseCustomer = (id: number | "") => {
    const cust = props.customers.find((c) => c.id === id);
    setV((p) => ({ ...p, customerId: id, siteId: "", unitPrice: String(priceFor(id, "")), taxCategory: cust?.defaultTaxRate === 8 ? "T8" : cust?.defaultTaxRate === 0 ? "EXEMPT" : "T10" }));
  };
  const chooseSite = (id: number | "") => setV((p) => ({ ...p, siteId: id, unitPrice: String(priceFor(p.customerId, id)) }));

  let qtyX1000 = 0;
  let qtyErr = "";
  try { qtyX1000 = parseQuantity(v.manDays || "0"); } catch { qtyErr = "人工数は 0.5 のような数字で入力してください"; }
  const labor = qtyErr ? 0 : lineAmount(qtyX1000, num(v.unitPrice));
  const expenses = num(v.transport) + num(v.highway) + num(v.parking) + num(v.material) + num(v.other);
  const total = labor + expenses;
  const rate = v.taxCategory === "T10" ? 10 : v.taxCategory === "T8" ? 8 : 0;
  const tax = Math.round((total * rate) / 100);

  const payload = () => ({
    workDates: multi ? dates : [v.workDate],
    customerId: v.customerId,
    siteId: v.siteId || null,
    newSiteName: v.siteId ? "" : newSite,
    description: v.description,
    manDays: v.manDays || "0",
    unitPrice: num(v.unitPrice),
    workHours: v.workHours,
    transport: num(v.transport),
    highway: num(v.highway),
    parking: num(v.parking),
    material: num(v.material),
    other: num(v.other),
    otherLabel: v.otherLabel,
    taxCategory: v.taxCategory,
    notes: v.notes,
  });

  async function submit(nextDay: boolean) {
    setMsg(null);
    if (!v.customerId) return setMsg({ tone: "red", text: "取引先を選んでください" });
    if (qtyErr) return setMsg({ tone: "red", text: qtyErr });
    setBusy(true);
    try {
      if (props.mode === "edit" && props.id) {
        if (props.billingStatus !== "UNBILLED" && !confirmOpen) { setConfirmOpen(true); return; }
        const r = await updateWorkLogAction(props.id, payload() as never, props.billingStatus !== "UNBILLED", reason);
        if (r?.error) setMsg({ tone: "red", text: r.error });
        else { setConfirmOpen(false); setMsg({ tone: "green", text: r?.message ?? "保存しました" }); router.refresh(); }
        return;
      }
      const r = await createWorkLogsAction(payload() as never);
      if (r?.error) return setMsg({ tone: "red", text: r.error });
      setMsg({ tone: "green", text: `${r?.message}（${(multi ? dates : [v.workDate]).join("、")}）` });
      router.refresh();
      if (nextDay) {
        const nd = addDays(multi ? [...dates].sort().at(-1)! : v.workDate, 1);
        setV((p) => ({ ...p, workDate: nd }));
        setDates([nd]);
        if (!v.siteId && newSite) setNewSite(newSite);
      } else {
        setV((p) => ({ ...p, workDate: props.today, notes: "" }));
        setDates([props.today]);
      }
    } finally {
      setBusy(false);
    }
  }

  const duplicateLast = () => {
    if (!props.lastLog) return;
    setV({ ...props.lastLog, workDate: v.workDate });
    setMsg({ tone: "green", text: "前回の日報の内容をコピーしました。作業日を確認して登録してください。" });
  };

  return (
    <div className="space-y-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {props.mode === "edit" && props.billingStatus !== "UNBILLED" && (
        <Alert tone="orange">この日報は{props.billingStatus === "BILLED" ? "請求済み" : "請求書（下書き）に含まれています"}。修正しても発行済みの請求書の金額は変わりません。修正には理由の入力が必要です（修正履歴に残ります）。</Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {props.mode === "new" && props.lastLog && <Button type="button" variant="secondary" size="sm" onClick={duplicateLast}><Copy size={16} />前回の日報を複製</Button>}
        {props.mode === "new" && <Button type="button" variant={multi ? "primary" : "secondary"} size="sm" onClick={() => setMulti(!multi)}><CalendarPlus size={16} />複数日まとめて登録</Button>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {!multi ? (
          <Field label="作業日" required><Input type="date" value={v.workDate} onChange={(e) => set("workDate", e.target.value)} required /></Field>
        ) : (
          <Field label="作業日（複数）" hint="日付を選ぶと追加されます" className="sm:col-span-2">
            <Input type="date" value="" onChange={(e) => e.target.value && setDates((d) => [...new Set([...d, e.target.value])].sort())} aria-label="作業日を追加" />
            <div className="mt-2 flex flex-wrap gap-1">
              {dates.map((d) => (
                <span key={d} className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-1 text-sm">{d}<button type="button" aria-label={`${d}を外す`} onClick={() => setDates(dates.filter((x) => x !== d))}><X size={14} /></button></span>
              ))}
            </div>
          </Field>
        )}
        <Field label="取引先" required>
          <Select value={v.customerId} onChange={(e) => chooseCustomer(e.target.value ? Number(e.target.value) : "")} required>
            <option value="">選んでください</option>
            {sortedCustomers.map((c, i) => <option key={c.id} value={c.id}>{i < props.recentCustomerIds.length && props.recentCustomerIds.includes(c.id) ? "★ " : ""}{c.name}</option>)}
          </Select>
        </Field>
        <Field label="現場名" hint={!v.siteId ? "一覧にない場合は下に新しい現場名を入力" : undefined}>
          <Select value={v.siteId} onChange={(e) => chooseSite(e.target.value ? Number(e.target.value) : "")} disabled={!v.customerId}>
            <option value="">{v.customerId ? "（選ばない／新しい現場）" : "先に取引先を選んでください"}</option>
            {sitesForCustomer.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          {!v.siteId && v.customerId && props.mode === "new" && <Input className="mt-2" placeholder="新しい現場名（任意）" value={newSite} onChange={(e) => setNewSite(e.target.value)} />}
        </Field>
        <Field label="作業内容">
          <Input list="desc-list" value={v.description} onChange={(e) => set("description", e.target.value)} placeholder="例：配管工事" />
          <datalist id="desc-list">{props.descriptions.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="人工数" required error={qtyErr || undefined}>
          <div className="flex gap-1">
            <Input inputMode="decimal" value={v.manDays} onChange={(e) => set("manDays", e.target.value)} className="w-24" />
            {["0.5", "1", "1.5", "2"].map((q) => <Button key={q} type="button" variant={v.manDays === q ? "primary" : "secondary"} size="sm" className="h-11 px-2" onClick={() => set("manDays", q)}>{q}</Button>)}
          </div>
        </Field>
        <Field label="人工単価（円）" hint="現場 → 取引先 → 会社の順で自動入力"><Input inputMode="numeric" value={v.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} /></Field>
        <Field label="交通費（円）"><Input inputMode="numeric" value={v.transport} onChange={(e) => set("transport", e.target.value)} placeholder="0" /></Field>
        <div className="flex items-end">
          <Button type="button" variant="ghost" onClick={() => setMore(!more)}>{more ? <ChevronUp size={18} /> : <ChevronDown size={18} />}詳細（高速代・駐車場・材料費など）</Button>
        </div>
      </div>
      {more && (
        <div className="grid gap-4 rounded-xl bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="高速道路代"><Input inputMode="numeric" value={v.highway} onChange={(e) => set("highway", e.target.value)} placeholder="0" /></Field>
          <Field label="駐車場代"><Input inputMode="numeric" value={v.parking} onChange={(e) => set("parking", e.target.value)} placeholder="0" /></Field>
          <Field label="材料費"><Input inputMode="numeric" value={v.material} onChange={(e) => set("material", e.target.value)} placeholder="0" /></Field>
          <Field label="その他請求対象経費"><div className="flex gap-1"><Input value={v.otherLabel} onChange={(e) => set("otherLabel", e.target.value)} placeholder="名称" className="w-28" /><Input inputMode="numeric" value={v.other} onChange={(e) => set("other", e.target.value)} placeholder="0" /></div></Field>
          <Field label="作業時間（時間）"><Input inputMode="decimal" value={v.workHours} onChange={(e) => set("workHours", e.target.value)} placeholder="例：8" /></Field>
          <Field label="税区分">
            <Select value={v.taxCategory} onChange={(e) => set("taxCategory", e.target.value)}><option value="T10">10%</option><option value="T8">8%</option><option value="EXEMPT">非課税</option><option value="NONTAX">不課税</option></Select>
          </Field>
          <Field label="備考" className="sm:col-span-2"><Textarea value={v.notes} onChange={(e) => set("notes", e.target.value)} className="min-h-11" /></Field>
        </div>
      )}
      <div className="rounded-xl border border-navy-100 bg-navy-50 p-3 text-sm">
        <div className="flex flex-wrap gap-x-6 gap-y-1 tabular">
          <span>人工 {qtyString(qtyX1000)} × {yen(num(v.unitPrice))} = <b>{yen(labor)}</b></span>
          <span>経費 <b>{yen(expenses)}</b></span>
          <span>合計（税抜） <b className="text-lg text-navy-700">{yen(total)}</b></span>
          <span>税込 {yen(total + tax)}{multi && dates.length > 1 ? `（${dates.length}日分で ${yen((total + tax) * dates.length)}）` : ""}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="lg" disabled={busy} onClick={() => submit(false)}>{props.mode === "edit" ? "修正を保存" : "登録する"}</Button>
        {props.mode === "new" && <Button type="button" size="lg" variant="secondary" disabled={busy} onClick={() => submit(true)}>登録して翌日も同じ現場で入力</Button>}
      </div>
      {confirmOpen && (
        <Modal title="請求書に含まれている日報の修正" onClose={() => setConfirmOpen(false)}>
          <p className="mb-3 text-sm">この日報はすでに請求書に含まれています。修正しても発行済みの請求書は変わりません。必要なら請求書を「修正して再発行」してください。</p>
          <label className="block text-sm font-bold">修正の理由（必須）<textarea value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 min-h-20 w-full rounded-lg border border-slate-300 p-2" /></label>
          <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" onClick={() => setConfirmOpen(false)}>やめる</Button><Button disabled={!reason.trim() || busy} onClick={() => submit(false)}>理由を記録して修正する</Button></div>
        </Modal>
      )}
    </div>
  );
}
