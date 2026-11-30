import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, TableWrap, Badge } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { PaymentForm } from "@/components/payment-form";
import { invoiceBalances } from "@/lib/server/services/finance";
import { yen } from "@/lib/format";
import { todayJST } from "@/lib/calc/dates";
import { cancelPaymentAction } from "@/app/actions";

export const dynamic = "force-dynamic";
const TONE: Record<string, "green" | "yellow" | "orange" | "red"> = { 入金済: "green", 一部入金: "yellow", 未入金: "orange", 期限超過: "red" };

export default async function Payments({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const f = (await searchParams).filter;
  const d = await withUser(async (tx) => ({
    bal: await invoiceBalances(tx),
    clients: (await tx`select id, name from clients order by kana, name`) as unknown as { id: string; name: string }[],
    pays: await tx`select p.id, p.paid_on::text, p.amount, p.fee, p.status, p.notes, c.name from payments p join clients c on c.id = p.client_id order by p.paid_on desc limit 50`,
  }));
  const rows = d.bal.filter((b) => (f === "overdue" ? b.payStatus === "期限超過" : f === "open" ? b.outstanding > 0 : true));
  const sum = (k: string) => d.bal.filter((b) => b.payStatus === k).reduce((s, b) => s + b.outstanding, 0);
  return (
    <div className="space-y-4">
      <PageHeader title="入金" description="銀行APIとは接続していません。通帳やネットバンキングを見て、入金を登録してください（自動で入金を検知する機能はありません）。" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label="未入金" value={yen(sum("未入金"))} tone="orange" href="/payments?filter=open" /><Stat label="一部入金の残り" value={yen(sum("一部入金"))} tone="orange" /><Stat label="期限超過" value={yen(sum("期限超過"))} tone="red" href="/payments?filter=overdue" /><Stat label="請求書（確定）" value={`${d.bal.length}件`} /></div>
      <Card title="入金を登録"><PaymentForm clients={d.clients} invoices={d.bal} today={todayJST()} /></Card>
      <TableWrap><table className="data"><thead><tr><th>請求書</th><th>取引先</th><th>支払期限</th><th className="num">請求金額</th><th className="num">入金額</th><th className="num">手数料・調整</th><th className="num">未入金残高</th><th>状況</th></tr></thead><tbody>
        {rows.map((b) => <tr key={b.id}><td>{b.number}</td><td>{b.client_name}</td><td>{b.due_date}</td><td className="num">{yen(b.total)}</td><td className="num">{yen(b.received)}</td><td className="num">{yen(b.settled - b.received)}</td><td className="num font-bold">{yen(b.outstanding)}</td><td><Badge tone={TONE[b.payStatus]}>{b.payStatus}</Badge></td></tr>)}
      </tbody></table></TableWrap>
      <Card title="入金の記録"><TableWrap><table className="data"><thead><tr><th>入金日</th><th>取引先</th><th className="num">金額</th><th className="num">手数料</th><th>状態</th><th>備考</th><th /></tr></thead><tbody>
        {d.pays.map((p) => <tr key={p.id}><td>{p.paid_on}</td><td>{p.name}</td><td className="num">{yen(Number(p.amount))}</td><td className="num">{yen(Number(p.fee))}</td><td>{p.status === "active" ? "有効" : <Badge>取消</Badge>}</td><td>{p.notes}</td><td>{p.status === "active" && <ConfirmAction action={cancelPaymentAction} fields={{ id: p.id }} label="取消" title="入金の取消" body="記録は消さずに「取消」にします。" needReason danger />}</td></tr>)}
      </tbody></table></TableWrap></Card>
    </div>
  );
}
