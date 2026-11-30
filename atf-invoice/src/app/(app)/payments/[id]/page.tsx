import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card, Badge, Alert, Field, Input, Select, Textarea } from "@/components/ui";
import { ConfirmAction, ActionForm, SubmitButton } from "@/components/client";
import { paymentsWithUnapplied } from "@/lib/services/queries";
import { payableInvoices } from "@/lib/services/pay-data";
import { yen } from "@/lib/money";
import { nowJSTString, todayJST } from "@/lib/dates";
import { PAY_METHOD } from "@/lib/labels";
import { cancelPaymentAction, editPaymentAction, applyUnappliedAction, refundAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function PaymentDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const [p] = await paymentsWithUnapplied({ id });
  if (!p) {
    const r = await prisma.payment.findUnique({ where: { id } });
    if (!r) notFound();
    return <div><PageHeader title="返金の記録" /><Card>{r.paymentDate} {yen(r.amount)}（入金 #{r.refundOfId} の返金）</Card></div>;
  }
  const history = await prisma.auditLog.findMany({ where: { entity: "Payment", entityId: String(id) }, orderBy: { createdAt: "desc" } });
  const refunds = await prisma.payment.findMany({ where: { refundOfId: id } });
  const candidates = p.unapplied > 0 ? (await payableInvoices()).filter((i) => !p.customerId || i.customerId === p.customerId) : [];
  const active = p.status === "ACTIVE";
  return (
    <div className="space-y-4">
      <PageHeader
        title={`入金 ${p.paymentDate} ${yen(p.amount)}`}
        description={<>{p.customer?.name ?? "取引先未設定"}・{PAY_METHOD[p.method]}{!active && <Badge className="ml-2">取消済み</Badge>}{p.bankTransactionId && <Badge tone="blue" className="ml-2">銀行明細から登録</Badge>}</>}
        actions={active && <ConfirmAction action={cancelPaymentAction} fields={{ id }} label="入金を取り消す" title="入金の取消" body="取消すと、充当していた請求書の未入金残高が元に戻ります。入金の記録は削除されず「取消」として履歴に残ります。" needReason danger confirmLabel="取り消す" />}
      />
      {!active && <Alert tone="orange">この入金は取り消されています（{p.cancelReason}）。再登録する場合は「入金を登録」から新しく登録してください。</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="充当先">
          <ul className="space-y-1 text-sm">
            {p.allocations.map((a) => <li key={a.id} className={a.status !== "ACTIVE" ? "text-slate-400 line-through" : ""}><Link href={`/invoices/${a.invoiceId}`} className="font-bold text-navy-700 underline">{a.invoice.invoiceNumber}</Link> {a.invoice.billToName}　{yen(a.amount)}</li>)}
            {!p.allocations.length && <li className="text-slate-500">請求書への充当はありません</li>}
          </ul>
          <dl className="mt-3 grid grid-cols-2 text-sm tabular">
            <dt>入金額</dt><dd className="text-right">{yen(p.amount)}</dd>
            <dt>充当額</dt><dd className="text-right">{yen(p.allocated)}</dd>
            <dt>返金額</dt><dd className="text-right">{yen(p.refunded)}</dd>
            <dt className="font-bold">未充当残高</dt><dd className="text-right font-bold text-orange-700">{yen(p.unapplied)}</dd>
          </dl>
          {refunds.length > 0 && <ul className="mt-2 text-sm">{refunds.map((r) => <li key={r.id}>返金 {r.paymentDate} {yen(r.amount)} {r.notes}</li>)}</ul>}
        </Card>
        {active && (
          <Card title="入金の修正">
            <ActionForm action={editPaymentAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={id} />
              <Field label="入金日"><Input type="date" name="paymentDate" defaultValue={p.paymentDate} /></Field>
              <Field label="入金額"><Input name="amount" defaultValue={p.amount} inputMode="numeric" /></Field>
              <Field label="入金方法"><Select name="method" defaultValue={p.method}><option value="BANK">銀行振込</option><option value="CASH">現金</option><option value="OTHER">その他</option></Select></Field>
              <Field label="備考"><Input name="notes" defaultValue={p.notes} /></Field>
              <Field label="修正の理由（必須・履歴に残ります）" className="sm:col-span-2"><Textarea name="reason" required className="min-h-16" /></Field>
              <div><SubmitButton variant="secondary">修正する</SubmitButton></div>
            </ActionForm>
          </Card>
        )}
      </div>
      {active && p.unapplied > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="未充当残高を請求書に充当">
            {candidates.length ? (
              <ActionForm action={applyUnappliedAction} className="grid gap-3">
                <input type="hidden" name="paymentId" value={id} />
                <Field label="請求書"><Select name="invoiceId">{candidates.map((c) => <option key={c.id} value={c.id}>{c.invoiceNumber} {c.customerName} 未入金 {yen(c.outstanding)}</option>)}</Select></Field>
                <Field label="充当額"><Input name="amount" defaultValue={Math.min(p.unapplied, candidates[0].outstanding)} inputMode="numeric" /></Field>
                <div><SubmitButton>充当する</SubmitButton></div>
              </ActionForm>
            ) : <p className="text-sm text-slate-500">充当できる未入金の請求書がありません。</p>}
          </Card>
          <Card title="返金を記録">
            <ActionForm action={refundAction} className="grid gap-3">
              <input type="hidden" name="paymentId" value={id} />
              <Field label="返金日"><Input type="date" name="date" defaultValue={todayJST()} /></Field>
              <Field label="返金額"><Input name="amount" defaultValue={p.unapplied} inputMode="numeric" /></Field>
              <Field label="メモ"><Input name="notes" /></Field>
              <div><ConfirmLike /></div>
            </ActionForm>
          </Card>
        </div>
      )}
      <Card title="修正・取消の履歴">
        <ul className="space-y-2 text-sm">
          {history.map((h) => <li key={h.id}><b>{nowJSTString(h.createdAt)}</b>　{({ CREATE: "登録", EDIT: "修正", CANCEL: "取消", APPLY: "充当", REFUND: "返金" } as Record<string, string>)[h.action] ?? h.action}{h.reason && `（理由：${h.reason}）`}{h.action === "EDIT" && h.before && <div className="text-xs text-slate-500">修正前：{h.before}</div>}</li>)}
        </ul>
      </Card>
    </div>
  );
}

function ConfirmLike() {
  return <SubmitButton variant="warning">返金を記録する</SubmitButton>;
}
