import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, LinkButton, TableWrap, Badge, Empty, Input, Button } from "@/components/ui";
import { listInvoices, ISSUED_WHERE } from "@/lib/services/queries";
import { yen } from "@/lib/money";
import { termsLabel } from "@/lib/dates";
import { SEND_METHOD } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; all?: string }> }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const customers = await prisma.customer.findMany({
    where: { deletedAt: null, ...(sp.all ? {} : { status: "ACTIVE" }), ...(q ? { OR: [{ name: { contains: q } }, { nameKana: { contains: q } }, { code: { contains: q } }] } : {}) },
    orderBy: { code: "asc" },
  });
  const invs = await listInvoices(ISSUED_WHERE);
  return (
    <div>
      <PageHeader title="取引先管理" actions={<LinkButton href="/customers/new">＋ 取引先を追加</LinkButton>} />
      <form className="mb-3 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="会社名・フリガナ・IDで検索" className="max-w-xs" />
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} className="h-4 w-4" />取引停止も表示</label>
        <Button type="submit" variant="secondary">検索</Button>
      </form>
      {customers.length === 0 ? (
        <Empty title="取引先がまだありません">「取引先を追加」から登録してください。</Empty>
      ) : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>ID</th><th>会社名</th><th>支払条件</th><th>送付方法</th><th className="num">累計請求額</th><th className="num">未入金残高</th><th className="num">期限超過</th><th>状態</th></tr></thead>
            <tbody>
              {customers.map((c) => {
                const mine = invs.filter((i) => i.customerId === c.id);
                const out = mine.reduce((s, i) => s + Math.max(0, i.bal.outstanding), 0);
                const od = mine.filter((i) => i.bal.overdue).reduce((s, i) => s + i.bal.outstanding, 0);
                return (
                  <tr key={c.id}>
                    <td className="text-xs text-slate-500">{c.code}</td>
                    <td><Link href={`/customers/${c.id}`} className="font-bold text-navy-700 hover:underline">{c.name}</Link> <span className="text-xs text-slate-500">{c.honorific}</span></td>
                    <td className="text-sm">{termsLabel(c)}</td>
                    <td className="text-sm">{SEND_METHOD[c.sendMethod]}</td>
                    <td className="num">{yen(mine.reduce((s, i) => s + i.total, 0))}</td>
                    <td className="num">{out ? <span className="font-bold text-orange-700">{yen(out)}</span> : "¥0"}</td>
                    <td className="num">{od ? <span className="font-bold text-red-700">{yen(od)}</span> : "-"}</td>
                    <td>{c.status === "ACTIVE" ? <Badge tone="green">取引中</Badge> : <Badge>取引停止</Badge>}</td>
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
