import { notFound } from "next/navigation";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Field, Input, Alert, Badge, Textarea } from "@/components/ui";
import { ActionForm, SubmitButton, ConfirmAction } from "@/components/client";
import { yen, dt } from "@/lib/format";
import * as A from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function InvoiceDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const d = await withUser(async (tx) => {
    const [inv] = await tx`select i.*, i.issue_date::text as issue, i.due_date::text as due, i.billing_month::text as bm, c.name as client from invoices i join clients c on c.id = i.client_id where i.id = ${id}`;
    if (!inv) return null;
    const items = await tx`select i.*, p.sheet_label from invoice_items i left join projects p on p.id = i.project_id where invoice_id = ${id} order by sort`;
    const [links] = await tx`select count(daily_report_id)::int as reports, count(revenue_entry_id)::int as revs from invoice_source_links where invoice_id = ${id}`;
    const hist = await tx`select action, created_at, reason from audit_logs where entity = 'invoice' and entity_id = ${id} order by created_at desc`;
    return { inv, items, links, hist };
  });
  if (!d) notFound();
  const { inv } = d;
  const draft = inv.status === "draft";
  return (
    <div className="space-y-4">
      <PageHeader title={inv.number ? `請求書 ${inv.number}` : "請求書（下書き）"} description={<span>{inv.client}・{inv.bm.slice(0, 7)}分　{draft ? <Badge tone="orange">下書き（未確定）</Badge> : inv.status === "cancelled" ? <Badge>取消</Badge> : <Badge tone="navy">確定</Badge>}</span>}
        actions={<>
          {draft && <ConfirmAction action={A.issueInvoiceAction} fields={{ id }} label="⑧ 確定してPDFを発行" variant="primary" size="lg" title="請求書の確定" body={<>合計 <b>{yen(Number(inv.total))}</b>（税込）で確定します。確定すると請求書番号が決まり、内容は変更できなくなります（訂正は取消して作り直します）。</>} confirmLabel="確定する" />}
          {inv.status === "issued" && (inv.pdf_path ? <a href={`/api/invoices/${id}/pdf`} className="inline-flex h-14 items-center rounded-lg bg-navy-700 px-6 text-lg font-bold text-white">⑨ PDFを開く</a> : <ActionForm action={A.regeneratePdfAction}><input type="hidden" name="id" value={id} /><SubmitButton size="lg">PDFを作り直す</SubmitButton></ActionForm>)}
          <a href={`/api/summary?client=${inv.client_id}&month=${inv.bm.slice(0, 7)}`} target="_blank" className="inline-flex h-14 items-center rounded-lg border border-navy-200 bg-white px-6 font-bold text-navy-700">請求書総括表</a>
          {inv.status !== "cancelled" && <ConfirmAction action={A.cancelInvoiceAction} fields={{ id }} label="取消" title="請求書の取消" body="取消すと、含まれていた日報・売上は未請求に戻ります（請求書番号は再利用しません）。入金がある場合は先に入金を取り消してください。" needReason danger size="lg" />}
        </>} />
      {draft && <Alert>⑤ 金額を確認 → ⑥ 必要なら調整 → ⑦ プレビューを確認 → ⑧ 確定、の順に進めます。取り込んだ日報 {d.links.reports}件・売上計上 {d.links.revs}件。</Alert>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card title="明細">
            <TableWrap><table className="data"><thead><tr><th>品目・作業内容</th><th className="num">数量</th><th>単位</th><th className="num">単価</th><th className="num">金額</th></tr></thead><tbody>
              {d.items.map((i) => <tr key={i.id}><td>{i.description}</td><td className="num">{String(i.quantity).replace(/\.?0+$/, "")}</td><td>{i.unit}</td><td className="num">{yen(Number(i.unit_price))}</td><td className="num">{yen(Number(i.amount))}</td></tr>)}
            </tbody></table></TableWrap>
            <dl className="mt-3 grid grid-cols-2 text-base tabular"><dt>小計（税抜）</dt><dd className="text-right">{yen(Number(inv.subtotal))}</dd><dt>消費税</dt><dd className="text-right">{yen(Number(inv.tax_total))}</dd><dt className="text-lg font-bold">合計（税込）</dt><dd className="text-right text-2xl font-bold text-navy-700">{yen(Number(inv.total))}</dd></dl>
            <p className="mt-1 text-xs text-slate-500">消費税は税率ごとの合計に対して1回だけ端数処理しています。</p>
          </Card>
          {draft && (
            <>
              <Card title="⑥ 調整（追加・値引き）"><ActionForm action={A.invoiceAdjustAction} resetOnSuccess className="grid gap-3 sm:grid-cols-3 sm:items-end"><input type="hidden" name="id" value={id} /><Field label="内容"><Input name="description" placeholder="例：追加作業／値引き" /></Field><Field label="金額（税抜・値引きはマイナス）"><Input name="amount" inputMode="numeric" /></Field><SubmitButton variant="secondary">明細を追加</SubmitButton></ActionForm></Card>
              <Card title="請求日・支払期限・件名"><ActionForm action={A.updateInvoiceHeaderAction} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="id" value={id} /><Field label="請求日"><Input type="date" name="issue_date" defaultValue={inv.issue} /></Field><Field label="支払期限"><Input type="date" name="due_date" defaultValue={inv.due ?? ""} /></Field><Field label="件名"><Input name="subject" defaultValue={inv.subject} /></Field><Field label="備考"><Textarea name="notes" defaultValue={inv.notes} className="min-h-11" /></Field><div><SubmitButton variant="secondary">保存</SubmitButton></div></ActionForm></Card>
            </>
          )}
          <Card title="履歴"><ul className="text-sm">{d.hist.map((h, i) => <li key={i}>{dt(h.created_at)}　{({ CREATE: "作成", ADJUST: "調整", ISSUE: "確定", CANCEL: "取消" } as Record<string, string>)[h.action] ?? h.action}{h.reason ? `（${h.reason}）` : ""}</li>)}</ul></Card>
        </div>
        <Card title="⑦ プレビュー"><iframe title="請求書プレビュー" src={`/api/invoices/${id}/html`} className="h-[80vh] w-full rounded border bg-white" /></Card>
      </div>
    </div>
  );
}
