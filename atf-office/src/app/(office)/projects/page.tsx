import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, TableWrap, Badge, LinkButton, Select, Button } from "@/components/ui";
import { projectStats } from "@/lib/server/services/project-stats";
import { yen, num, PROJECT_STATUS, CONTRACT } from "@/lib/format";
import { pct } from "@/lib/calc/pl";

export const dynamic = "force-dynamic";

export default async function Projects({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const st = (await searchParams).status ?? "active";
  const rows = await withUser(async (tx) => {
    const ps = await tx`select p.id, c.name as client from projects p join clients c on c.id = p.client_id ${st === "all" ? tx`` : tx`where p.status = ${st}`} order by p.sheet_label`;
    return Promise.all(ps.map(async (p) => ({ ...(await projectStats(tx, p.id)), client: p.client as string })));
  });
  return (
    <div className="space-y-4">
      <PageHeader title="現場" description="現場ごとの人工・売上・原価・粗利益（承認済みのデータで集計）" actions={<LinkButton href="/projects/new">＋ 現場を登録</LinkButton>} />
      <form className="flex gap-2"><Select name="status" defaultValue={st} className="w-40"><option value="all">すべて</option>{Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button type="submit" variant="secondary">表示</Button></form>
      <TableWrap><table className="data"><thead><tr><th>現場</th><th>取引先</th><th>契約</th><th>状態</th><th className="num">総人工</th><th className="num">残業</th><th className="num">人数</th><th className="num">売上見込</th><th className="num">確定売上</th><th className="num">現場原価</th><th className="num">粗利益</th><th className="num">粗利益率</th><th className="num">予算との差</th></tr></thead><tbody>
        {rows.map((r) => <tr key={r.p.id}><td><Link href={`/projects/${r.p.id}`} className="font-bold text-navy-700 underline">{r.p.sheet_label}</Link>{r.p.business_no && <div className="text-xs text-slate-500">{r.p.business_no}</div>}</td><td>{r.client}</td><td>{CONTRACT[r.p.contract_type]}</td><td><Badge tone={r.p.status === "active" ? "green" : "gray"}>{PROJECT_STATUS[r.p.status]}</Badge></td><td className="num">{num(r.manDays)}</td><td className="num">{num(r.overtime)}</td><td className="num">{r.staff}</td><td className="num">{yen(r.expectedSales)}</td><td className="num">{yen(r.pl.sales)}</td><td className="num">{yen(r.pl.projectCost)}</td><td className={`num ${r.pl.grossProfit < 0 ? "text-red-700" : ""}`}>{yen(r.pl.grossProfit)}</td><td className="num">{pct(r.pl.grossMargin)}</td><td className={`num ${r.budgetDiff !== null && r.budgetDiff < 0 ? "text-red-700" : ""}`}>{r.budgetDiff === null ? "予算なし" : yen(r.budgetDiff)}</td></tr>)}
      </tbody></table></TableWrap>
      <p className="text-xs text-slate-500">粗利益は「確定売上 − 現場原価」です。人件費は「人件費」画面で計算した支給見込を使います（未計算の月は0円）。</p>
    </div>
  );
}
