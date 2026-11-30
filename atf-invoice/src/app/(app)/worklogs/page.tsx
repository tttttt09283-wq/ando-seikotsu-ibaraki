import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, LinkButton, TableWrap, Badge, Empty, Select, Button, Input, Stat } from "@/components/ui";
import { listWorkLogs, sumWorkLogs } from "@/lib/services/queries";
import { yen, formatQuantity } from "@/lib/money";
import { todayJST, monthStart, monthEnd, parts, weekday } from "@/lib/dates";
import { BILLING_STATUS } from "@/lib/labels";

export const dynamic = "force-dynamic";
const W = ["日", "月", "火", "水", "木", "金", "土"];

export default async function WorkLogs({ searchParams }: { searchParams: Promise<{ ym?: string; customer?: string; site?: string; billing?: string }> }) {
  const sp = await searchParams;
  const [ty, tm] = parts(todayJST());
  const ym = sp.ym === "all" ? "all" : sp.ym && /^\d{4}-\d{2}$/.test(sp.ym) ? sp.ym : `${ty}-${String(tm).padStart(2, "0")}`;
  const [y, m] = ym === "all" ? [0, 0] : ym.split("-").map(Number);
  const where = {
    ...(ym !== "all" ? { workDate: { gte: monthStart(y, m), lte: monthEnd(y, m) } } : {}),
    ...(Number(sp.customer) ? { customerId: Number(sp.customer) } : {}),
    ...(Number(sp.site) ? { siteId: Number(sp.site) } : {}),
    ...(sp.billing ? { billingStatus: sp.billing } : {}),
  };
  const logs = await listWorkLogs(where);
  const sum = sumWorkLogs(logs);
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const sites = await prisma.site.findMany({ where: { deletedAt: null, ...(Number(sp.customer) ? { customerId: Number(sp.customer) } : {}) }, orderBy: { name: "asc" } });
  const unbilledByCustomer = new Map<number, number[]>();
  for (const l of logs) if (l.billingStatus === "UNBILLED") unbilledByCustomer.set(l.customerId, [...(unbilledByCustomer.get(l.customerId) ?? []), l.id]);
  return (
    <div className="space-y-4">
      <PageHeader title="日報一覧" actions={<><LinkButton href="/worklogs/new">＋ 日報を入力</LinkButton><LinkButton href="/calendar" variant="secondary">カレンダー</LinkButton></>} />
      <form className="flex flex-wrap gap-2">
        <Input type="month" name="ym" defaultValue={ym === "all" ? "" : ym} className="w-44" aria-label="年月" />
        <Select name="customer" defaultValue={sp.customer ?? ""} className="w-48"><option value="">すべての取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select name="site" defaultValue={sp.site ?? ""} className="w-48"><option value="">すべての現場</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Select name="billing" defaultValue={sp.billing ?? ""} className="w-40"><option value="">すべての請求状況</option>{Object.entries(BILLING_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Button type="submit" variant="secondary">絞り込む</Button>
        <LinkButton href="/worklogs?ym=all" variant="ghost">全期間</LinkButton>
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="件数" value={`${sum.count}件`} />
        <Stat label="稼働日数" value={`${sum.workDays}日`} />
        <Stat label="人工数" value={formatQuantity(sum.manDaysX1000)} />
        <Stat label="人工金額" value={yen(sum.labor)} />
        <Stat label="合計（税抜）" value={yen(sum.total)} sub={`経費 ${yen(sum.expense)}`} />
      </div>
      {unbilledByCustomer.size > 0 && (
        <div className="flex flex-wrap gap-2">
          {[...unbilledByCustomer.entries()].map(([cid, ids]) => (
            <LinkButton key={cid} href={`/invoices/from-worklogs?customer=${cid}&ids=${ids.join(",")}`} variant="warning" size="sm">{customers.find((c) => c.id === cid)?.name}：未請求{ids.length}件から請求書を作る</LinkButton>
          ))}
        </div>
      )}
      {!logs.length ? <Empty title="日報がありません">条件を変えるか、日報を入力してください。</Empty> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>日付</th><th>取引先</th><th>現場</th><th>作業内容</th><th className="num">人工数</th><th className="num">人工金額</th><th className="num">経費</th><th className="num">合計</th><th>請求状況</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap"><Link href={`/worklogs/${l.id}`} className="font-bold text-navy-700 hover:underline">{l.workDate}（{W[weekday(l.workDate)]}）</Link></td>
                  <td>{l.customer.name}</td>
                  <td>{l.site?.name ?? "-"}</td>
                  <td>{l.description}</td>
                  <td className="num">{formatQuantity(l.manDaysX1000)}</td>
                  <td className="num">{yen(l.labor)}</td>
                  <td className="num">{l.expenseSum ? yen(l.expenseSum) : "-"}</td>
                  <td className="num font-bold">{yen(l.total)}</td>
                  <td><Badge tone={l.billingStatus === "BILLED" ? "green" : l.billingStatus === "IN_DRAFT" ? "yellow" : "orange"}>{BILLING_STATUS[l.billingStatus]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}
