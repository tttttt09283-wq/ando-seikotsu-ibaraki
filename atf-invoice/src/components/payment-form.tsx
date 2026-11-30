"use client";
// 入金確認画面：確認ボタンを押した時点で入金を正式登録する
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select, Textarea, Alert, TableWrap } from "./ui";
import { registerPaymentAction } from "@/app/actions";
import { yen } from "@/lib/money";
import { FEE_MIN, FEE_MAX } from "@/lib/bank-labels";

export interface PayInvoice { id: number; invoiceNumber: string | null; customerId: number; customerName: string; total: number; paid: number; outstanding: number; dueDate: string | null; issueDate: string; feeBearer: string }

const toInt = (s: string) => {
  const v = Number(String(s).normalize("NFKC").replace(/[,¥円\s]/g, ""));
  return Number.isFinite(v) ? Math.round(v) : 0;
};

export function PaymentForm({ invoices, preselected, today, bankTx, returnTo }: { invoices: PayInvoice[]; preselected: number[]; today: string; bankTx?: { id: number; txDate: string; remaining: number; payerName: string; description: string } | null; returnTo: string }) {
  const router = useRouter();
  const [sel, setSel] = useState<number[]>(preselected);
  const selected = invoices.filter((i) => sel.includes(i.id)).sort((a, b) => (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate));
  const sumOutstanding = selected.reduce((s, i) => s + i.outstanding, 0);
  const [amount, setAmount] = useState(String(bankTx ? bankTx.remaining : sumOutstanding));
  const [date, setDate] = useState(bankTx?.txDate ?? today);
  const [method, setMethod] = useState("BANK");
  const [notes, setNotes] = useState("");
  const [manual, setManual] = useState<Record<number, string>>({});
  const [feeDecision, setFeeDecision] = useState<"AUTO" | "NONE" | "PENDING" | "APPROVED">("AUTO");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amt = toInt(amount);

  // 支払期限の古い順に自動で充当（手で変えた行はその金額）
  const alloc = useMemo(() => {
    let left = amt;
    return selected.map((i) => {
      const m = manual[i.id];
      const a = m !== undefined ? Math.max(0, toInt(m)) : Math.max(0, Math.min(i.outstanding, left));
      left -= a;
      return { invoiceId: i.id, amount: a };
    });
  }, [selected, amt, manual]);
  const allocSum = alloc.reduce((s, a) => s + a.amount, 0);
  const shortfall = sumOutstanding - allocSum;
  const unapplied = amt - allocSum;
  const feeLike = shortfall >= FEE_MIN && shortfall <= FEE_MAX && unapplied === 0;
  const effective = feeDecision === "AUTO" ? (feeLike ? "PENDING" : "NONE") : feeDecision;
  const feeInvoice = [...alloc].reverse().find((a) => { const inv = selected.find((s) => s.id === a.invoiceId)!; return inv.outstanding - a.amount > 0; });

  async function submit() {
    setMsg(null);
    if (amt <= 0) return setMsg("入金額を入力してください");
    if (allocSum > amt) return setMsg("充当額の合計が入金額を超えています");
    setBusy(true);
    try {
      const r = await registerPaymentAction({
        paymentDate: date,
        amount: amt,
        method: method as "BANK",
        notes,
        customerId: selected[0]?.customerId ?? null,
        allocations: alloc.filter((a) => a.amount > 0),
        feeAmount: effective !== "NONE" && shortfall > 0 ? shortfall : 0,
        feeInvoiceId: feeInvoice?.invoiceId ?? null,
        feeDecision: shortfall > 0 ? (effective as "NONE") : "NONE",
        bankTransactionId: bankTx?.id ?? null,
      });
      if (r?.error) return setMsg(r.error);
      router.push(returnTo);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const customerIds = new Set(selected.map((s) => s.customerId));
  const others = invoices.filter((i) => !sel.includes(i.id) && (customerIds.size === 0 || customerIds.has(i.customerId)));

  return (
    <div className="space-y-4">
      {msg && <Alert tone="red">{msg}</Alert>}
      {bankTx && <Alert>銀行明細：{bankTx.txDate}　{bankTx.payerName}　{bankTx.description}　入金額（未充当） <b>{yen(bankTx.remaining)}</b></Alert>}
      <TableWrap>
        <table className="data">
          <thead><tr><th>対象</th><th>取引先</th><th>請求書番号</th><th className="num">請求金額</th><th className="num">入金済み</th><th className="num">未入金残高</th><th>支払期限</th><th className="num">今回の充当額</th></tr></thead>
          <tbody>
            {selected.map((i) => {
              const a = alloc.find((x) => x.invoiceId === i.id)!;
              return (
                <tr key={i.id}>
                  <td><input type="checkbox" checked onChange={() => setSel(sel.filter((x) => x !== i.id))} className="h-5 w-5" aria-label="対象から外す" /></td>
                  <td>{i.customerName}</td><td className="font-bold">{i.invoiceNumber}</td><td className="num">{yen(i.total)}</td><td className="num">{yen(i.paid)}</td><td className="num font-bold text-orange-700">{yen(i.outstanding)}</td><td>{i.dueDate}</td>
                  <td className="num"><Input className="h-9 w-32 text-right" inputMode="numeric" value={manual[i.id] ?? String(a.amount)} onChange={(e) => setManual({ ...manual, [i.id]: e.target.value })} aria-label="今回の充当額" /></td>
                </tr>
              );
            })}
            {!selected.length && <tr><td colSpan={8} className="text-center text-slate-500">下から請求書を選んでください（請求書を選ばずに登録した入金は「未充当」として残ります）</td></tr>}
          </tbody>
        </table>
      </TableWrap>
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-bold text-navy-700">請求書を追加する（合算入金など）</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {others.map((i) => <li key={i.id}><Button type="button" variant="ghost" size="sm" onClick={() => setSel([...sel, i.id])}>＋ {i.customerName} {i.invoiceNumber} 未入金 {yen(i.outstanding)}（期限 {i.dueDate}）</Button></li>)}
          </ul>
        </details>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="入金日" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="今回の入金額（実際に受け取った金額）" required><Input inputMode="numeric" value={amount} onChange={(e) => { setAmount(e.target.value); setManual({}); }} className="text-right text-lg font-bold" /></Field>
        <Field label="入金方法"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK">銀行振込</option><option value="CASH">現金</option><option value="OTHER">その他</option></Select></Field>
        <Field label="備考"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-11" /></Field>
      </div>
      {shortfall > 0 && selected.length > 0 && (
        <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-sm">
          <p className="font-bold text-orange-900">未入金の差額 {yen(shortfall)} があります{feeLike ? "（振込手数料が差し引かれた可能性があります）" : ""}。</p>
          <p className="mb-2 text-orange-900">取引先の振込手数料の負担区分：{selected[0].feeBearer === "US" ? "当方負担" : "先方負担"}</p>
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2"><input type="radio" name="fee" checked={effective === "NONE"} onChange={() => setFeeDecision("NONE")} />一部入金として残す（差額は未入金のまま）</label>
            <label className="flex items-center gap-2"><input type="radio" name="fee" checked={effective === "PENDING"} onChange={() => setFeeDecision("PENDING")} />振込手数料として「確認待ち」で登録（承認するまで入金済みにしない）</label>
            <label className="flex items-center gap-2"><input type="radio" name="fee" checked={effective === "APPROVED"} onChange={() => setFeeDecision("APPROVED")} />振込手数料を当方負担として承認し、入金済みにする</label>
          </div>
        </div>
      )}
      {unapplied > 0 && <Alert tone="orange">請求書に充当されない {yen(unapplied)} は「未充当残高（過入金）」として入金に残ります。あとで他の請求書に充当したり、返金を記録できます。</Alert>}
      <div className="rounded-xl border border-navy-100 bg-navy-50 p-3 text-sm tabular">
        入金額 <b>{yen(amt)}</b> ＝ 充当 <b>{yen(allocSum)}</b>{unapplied > 0 && <> ＋ 未充当 <b>{yen(unapplied)}</b></>}
        {selected.length > 0 && <>　／　登録後の未入金残高 <b>{yen(Math.max(0, shortfall - (effective === "APPROVED" ? shortfall : 0)))}</b></>}
      </div>
      <Button size="lg" variant="success" disabled={busy} onClick={submit}>確認して入金を登録する</Button>
    </div>
  );
}
