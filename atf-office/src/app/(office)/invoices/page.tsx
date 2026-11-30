import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, TableWrap, Badge, LinkButton, Empty } from "@/components/ui";
import { yen } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Invoices() {
  const rows = await withUser((tx) => tx`select i.id, i.number, i.status, i.issue_date::text, i.due_date::text, i.billing_month::text, i.total, c.name as client, i.pdf_path,
    coalesce((select sum(a.amount + a.fee_amount + a.adjustment) from payment_allocations a join payments p on p.id = a.payment_id where a.invoice_id = i.id and p.status = 'active'),0)::bigint as settled
    from invoices i join clients c on c.id = i.client_id order by i.created_at desc limit 200`);
  return (
    <div className="space-y-4">
      <PageHeader title="請求書" actions={<LinkButton href="/invoices/new" size="lg">＋ 請求書を作る</LinkButton>} />
      {!rows.length ? <Empty title="請求書はまだありません" /> : (
        <TableWrap><table className="data"><thead><tr><th>請求書番号</th><th>取引先</th><th>対象月</th><th>請求日</th><th>支払期限</th><th className="num">請求額</th><th className="num">未入金</th><th>状態</th><th>PDF</th></tr></thead><tbody>
          {rows.map((r) => { const out = Number(r.total) - Number(r.settled); return (
            <tr key={r.id}><td><Link href={`/invoices/${r.id}`} className="font-bold text-navy-700 underline">{r.number ?? "下書き"}</Link></td><td>{r.client}</td><td>{r.billing_month.slice(0, 7)}</td><td>{r.issue_date}</td><td>{r.due_date}</td><td className="num">{yen(Number(r.total))}</td><td className="num">{r.status === "issued" ? yen(out) : "-"}</td>
              <td>{r.status === "draft" ? <Badge tone="orange">下書き</Badge> : r.status === "cancelled" ? <Badge>取消</Badge> : out <= 0 ? <Badge tone="green">入金済</Badge> : <Badge tone="navy">確定</Badge>}</td>
              <td>{r.pdf_path ? <a href={`/api/invoices/${r.id}/pdf`} className="text-navy-700 underline">PDF</a> : "-"}</td></tr>); })}
        </tbody></table></TableWrap>
      )}
    </div>
  );
}
