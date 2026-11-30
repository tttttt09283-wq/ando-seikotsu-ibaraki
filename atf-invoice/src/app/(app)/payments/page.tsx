import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, LinkButton, TableWrap, Empty, Select, Button, Stat, Card, Input, Badge } from "@/components/ui";
import { InvoiceStatusBadge } from "@/components/badges";
import { listInvoices, paymentsWithUnapplied, sumInvoices, receivedBetween, expectedBetween } from "@/lib/services/queries";
import { rowsByCustomerOutstanding } from "@/lib/services/analytics";
import { yen } from "@/lib/money";
import { todayJST, parts, monthStart, monthEnd, addMonths, addDays, diffDays } from "@/lib/dates";
import { AGING_LABEL, type AgingBucket } from "@/lib/payment-status";
import { PAY_METHOD } from "@/lib/labels";

export const dynamic = "force-dynamic";

const FILTERS: Record<string, string> = { all: "すべて", unpaid: "未入金のみ", partial: "一部入金のみ", paid: "入金済みのみ", overdue: "期限超過のみ", thisMonth: "今月入金予定", nextMonth: "来月入金予定" };

export default async function Payments({ searchParams }: { searchParams: Promise<{ filter?: string; customer?: string; from?: string; to?: string }> }) {
  const sp = await searchParams;
  const today = todayJST();
  const [y, m] = parts(today);
  const [ny, nm] = addMonths(y, m, 1);
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : monthStart(y, 1);
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : monthEnd(y, 12);
  const cust = Number(sp.customer) ? { customerId: Number(sp.customer) } : {};
  const all = await listInvoices({ status: { in: ["ISSUED", "ISSUING", "CANCELLED"] }, ...cust }, today);
  const live = all.filter((r) => r.status !== "CANCELLED");
  const period = live.filter((r) => r.issueDate >= from && r.issueDate <= to);
  const pt = sumInvoices(period);
  const allT = sumInvoices(live);
  const filter = sp.filter ?? "open";
  let rows = all;
  if (filter === "open") rows = live.filter((r) => r.bal.outstanding > 0);
  else if (filter === "unpaid") rows = live.filter((r) => r.bal.payStatus === "UNPAID");
  else if (filter === "partial") rows = live.filter((r) => r.bal.payStatus === "PARTIAL");
  else if (filter === "paid") rows = live.filter((r) => r.bal.payStatus === "PAID");
  else if (filter === "overdue") rows = live.filter((r) => r.bal.overdue);
  else if (filter === "thisMonth") rows = live.filter((r) => r.bal.outstanding > 0 && r.dueDate && r.dueDate >= monthStart(y, m) && r.dueDate <= monthEnd(y, m));
  else if (filter === "nextMonth") rows = live.filter((r) => r.bal.outstanding > 0 && r.dueDate && r.dueDate >= monthStart(ny, nm) && r.dueDate <= monthEnd(ny, nm));
  rows = [...rows].sort((a, b) => (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9"));
  const aging = new Map<AgingBucket, number>();
  for (const r of live) if (r.bal.agingBucket) aging.set(r.bal.agingBucket, (aging.get(r.bal.agingBucket) ?? 0) + r.bal.outstanding);
  const byCust = rowsByCustomerOutstanding(live);
  const unapplied = (await paymentsWithUnapplied({ status: "ACTIVE", ...cust })).filter((p) => p.unapplied > 0);
  const recent = await paymentsWithUnapplied(cust);
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const pendingAdj = await prisma.paymentAdjustment.findMany({ where: { status: "PENDING", invoice: cust }, include: { invoice: true } });
  const counts = { paid: period.filter((r) => r.bal.payStatus === "PAID").length, unpaid: period.filter((r) => r.bal.outstanding > 0).length };
  return (
    <div className="space-y-4">
      <PageHeader title="入金管理" actions={<><LinkButton href="/payments/new" variant="success">入金を登録</LinkButton><LinkButton href="/bank" variant="secondary">銀行CSVで照合</LinkButton></>} />
      <form className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-bold">請求日の期間<div className="flex items-center gap-1"><Input type="date" name="from" defaultValue={from} className="w-40" /><span>〜</span><Input type="date" name="to" defaultValue={to} className="w-40" /></div></label>
        <Select name="customer" defaultValue={sp.customer ?? ""} className="w-48"><option value="">すべての取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <input type="hidden" name="filter" value={filter} />
        <Button type="submit" variant="secondary">表示</Button>
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="期間の請求総額" value={yen(pt.billed)} sub={`${from}〜${to}`} />
        <Stat label="期間の請求への入金額" value={yen(pt.paid)} tone="green" sub={`入金率 ${pt.billed ? ((pt.paid / pt.billed) * 100).toFixed(1) + "%" : "算出不可"}`} />
        <Stat label="期間の実入金額（入金日基準）" value={yen(await receivedBetween(from, to, Number(sp.customer) || undefined))} sub="当月等の実際の入金。上の充当額とは別" />
        <Stat label="未入金残高（全期間）" value={yen(allT.outstanding)} tone="orange" />
        <Stat label="期限超過金額" value={yen(allT.overdue)} tone={allT.overdue ? "red" : undefined} />
        <Stat label="一部入金の残高" value={yen(allT.partialOutstanding)} tone="orange" />
        <Stat label="今月の入金予定" value={yen(expectedBetween(live, today, monthEnd(y, m)))} />
        <Stat label="来月の入金予定" value={yen(expectedBetween(live, monthStart(ny, nm), monthEnd(ny, nm)))} />
        <Stat label="今後30日の入金予定" value={yen(expectedBetween(live, today, addDays(today, 30)))} sub="期限超過分は含みません" />
        <Stat label="入金済み件数（期間）" value={`${counts.paid}件`} tone="green" />
        <Stat label="未入金件数（期間）" value={`${counts.unpaid}件`} tone="orange" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="未入金の経過期間（売掛金の滞留）">
          <ul className="space-y-1 text-sm">{(Object.keys(AGING_LABEL) as AgingBucket[]).map((k) => <li key={k} className="flex justify-between"><span>{AGING_LABEL[k]}</span><span className={`tabular font-bold ${k !== "BEFORE_DUE" && aging.get(k) ? "text-red-700" : ""}`}>{yen(aging.get(k) ?? 0)}</span></li>)}</ul>
        </Card>
        <Card title="取引先別の未入金残高">
          <ul className="space-y-1 text-sm">{byCust.map((c) => <li key={c.name} className="flex justify-between"><span>{c.name}</span><span className="tabular font-bold text-orange-700">{yen(c.value)}</span></li>)}{!byCust.length && <li className="text-slate-500">未入金はありません</li>}</ul>
        </Card>
      </div>
      {pendingAdj.length > 0 && (
        <Card title="確認待ちの差額（振込手数料など）">
          <ul className="text-sm">{pendingAdj.map((a) => <li key={a.id}><Link href={`/invoices/${a.invoiceId}`} className="font-bold text-navy-700 underline">{a.invoice.invoiceNumber}</Link>　{a.invoice.billToName}　{yen(a.amount)}　→ 請求書の画面で承認・却下してください</li>)}</ul>
        </Card>
      )}
      {unapplied.length > 0 && (
        <Card title="未充当残高（過入金）のある入金">
          <ul className="text-sm">{unapplied.map((p) => <li key={p.id}><Link href={`/payments/${p.id}`} className="font-bold text-navy-700 underline">{p.paymentDate} {p.customer?.name ?? "取引先未設定"}</Link>　未充当 {yen(p.unapplied)}</li>)}</ul>
        </Card>
      )}
      <div className="flex flex-wrap gap-1">
        {Object.entries({ open: "未入金・一部入金", ...FILTERS }).map(([k, v]) => <LinkButton key={k} href={`/payments?filter=${k}${sp.customer ? `&customer=${sp.customer}` : ""}`} size="sm" variant={filter === k ? "primary" : "secondary"}>{v}</LinkButton>)}
      </div>
      {!rows.length ? <Empty title="該当する請求書はありません" /> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>入金チェック</th><th>取引先</th><th>請求日</th><th>請求書番号</th><th className="num">請求額</th><th>支払期限</th><th>入金日</th><th className="num">入金額</th><th className="num">未入金残高</th><th className="num">経過日数</th><th>状況</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const bg = r.status === "CANCELLED" ? "bg-slate-50 text-slate-400" : r.bal.overdue ? "bg-red-50" : r.bal.payStatus === "PAID" ? "bg-emerald-50/60" : r.bal.payStatus === "PARTIAL" ? "bg-yellow-50" : "bg-orange-50/50";
                return (
                  <tr key={r.id} className={bg}>
                    <td>{r.status === "ISSUED" && r.bal.outstanding > 0 ? <Link href={`/payments/new?invoice=${r.id}`} className="inline-flex items-center gap-1 rounded border-2 border-slate-400 bg-white px-2 py-1 text-xs font-bold hover:border-emerald-600"><span className="inline-block h-4 w-4 rounded-sm border border-slate-400" />入金確認</Link> : r.bal.payStatus === "PAID" ? <span className="font-bold text-emerald-700">✓ 済</span> : null}</td>
                    <td>{r.customer.name}</td>
                    <td>{r.issueDate}</td>
                    <td><Link href={`/invoices/${r.id}`} className="font-bold text-navy-700 hover:underline">{r.invoiceNumber}</Link></td>
                    <td className="num">{yen(r.total)}</td>
                    <td className={r.bal.overdue ? "font-bold text-red-700" : ""}>{r.dueDate}</td>
                    <td>{r.lastPaymentDate ?? "-"}</td>
                    <td className="num">{r.bal.paid ? yen(r.bal.paid) : "-"}</td>
                    <td className="num font-bold">{r.bal.outstanding ? yen(r.bal.outstanding) : "-"}</td>
                    <td className="num">{r.bal.outstanding > 0 && r.dueDate ? (r.bal.overdue ? `${r.bal.overdueDays}日超過` : diffDays(today, r.dueDate) === 0 ? "本日期限" : `あと${diffDays(today, r.dueDate)}日`) : "-"}</td>
                    <td><InvoiceStatusBadge inv={r} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
      <Card title="最近の入金登録">
        <TableWrap>
          <table className="data">
            <thead><tr><th>入金日</th><th>取引先</th><th className="num">入金額</th><th>方法</th><th>充当先</th><th>状態</th></tr></thead>
            <tbody>{recent.slice(0, 20).map((p) => <tr key={p.id} className={p.status !== "ACTIVE" ? "text-slate-400" : ""}><td><Link href={`/payments/${p.id}`} className="font-bold text-navy-700 hover:underline">{p.paymentDate}</Link></td><td>{p.customer?.name}</td><td className="num">{yen(p.amount)}</td><td>{PAY_METHOD[p.method]}</td><td className="text-sm">{p.allocations.filter((a) => a.status === "ACTIVE").map((a) => `${a.invoice.invoiceNumber}（${yen(a.amount)}）`).join("、")}{p.unapplied > 0 && <Badge tone="orange" className="ml-1">未充当 {yen(p.unapplied)}</Badge>}</td><td>{p.status === "ACTIVE" ? "有効" : <Badge>取消</Badge>}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
