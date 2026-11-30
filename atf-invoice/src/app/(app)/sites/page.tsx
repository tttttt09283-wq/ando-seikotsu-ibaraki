import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, LinkButton, TableWrap, Badge, Empty, Select, Button } from "@/components/ui";
import { listWorkLogs, sumWorkLogs } from "@/lib/services/queries";
import { yen, formatQuantity } from "@/lib/money";
import { SITE_STATUS } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function Sites({ searchParams }: { searchParams: Promise<{ status?: string; customer?: string }> }) {
  const sp = await searchParams;
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const sites = await prisma.site.findMany({
    where: { deletedAt: null, ...(sp.status ? { status: sp.status } : {}), ...(Number(sp.customer) ? { customerId: Number(sp.customer) } : {}) },
    include: { customer: true },
    orderBy: [{ status: "asc" }, { id: "desc" }],
  });
  const logs = await listWorkLogs({ siteId: { in: sites.map((s) => s.id) } });
  return (
    <div>
      <PageHeader title="現場管理" actions={<LinkButton href="/sites/new">＋ 現場を追加</LinkButton>} />
      <form className="mb-3 flex flex-wrap gap-2">
        <Select name="status" defaultValue={sp.status ?? ""} className="w-40"><option value="">すべての状態</option>{Object.entries(SITE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select name="customer" defaultValue={sp.customer ?? ""} className="w-48"><option value="">すべての取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Button type="submit" variant="secondary">絞り込む</Button>
      </form>
      {!sites.length ? <Empty title="現場がありません">日報入力のときに新しい現場名を入れると自動で登録されます。</Empty> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>現場名</th><th>取引先</th><th>状態</th><th className="num">稼働日数</th><th className="num">人工数</th><th className="num">作業金額（税抜）</th><th className="num">未請求</th></tr></thead>
            <tbody>
              {sites.map((s) => {
                const mine = logs.filter((l) => l.siteId === s.id);
                const sum = sumWorkLogs(mine);
                const unbilled = mine.filter((l) => l.billingStatus !== "BILLED").reduce((a, l) => a + l.total, 0);
                return (
                  <tr key={s.id}>
                    <td><Link href={`/sites/${s.id}`} className="font-bold text-navy-700 hover:underline">{s.name}</Link><div className="text-xs text-slate-500">{s.code}</div></td>
                    <td>{s.customer.name}</td>
                    <td><Badge tone={s.status === "ACTIVE" ? "green" : s.status === "PAUSED" ? "orange" : "gray"}>{SITE_STATUS[s.status]}</Badge></td>
                    <td className="num">{sum.workDays}</td>
                    <td className="num">{formatQuantity(sum.manDaysX1000)}</td>
                    <td className="num">{yen(sum.total)}</td>
                    <td className="num">{unbilled ? <span className="font-bold text-orange-700">{yen(unbilled)}</span> : "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}
