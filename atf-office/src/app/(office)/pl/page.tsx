import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Select, Button, Alert } from "@/components/ui";
import { SeriesChart } from "@/components/charts";
import { plSeries, monthlyPL } from "@/lib/server/services/finance";
import { pct, type PL } from "@/lib/calc/pl";
import { yen } from "@/lib/format";
import { todayJST, parts } from "@/lib/calc/dates";

export const dynamic = "force-dynamic";
const ROWS: [keyof PL, string, boolean?][] = [["sales", "売上高", true], ["labor", "　人件費"], ["outsource", "　外注費"], ["material", "　材料費"], ["transport", "　交通費（高速・駐車場等）"], ["tools", "　現場専用工具費"], ["otherDirect", "　その他直接経費"], ["projectCost", "現場原価 計", true], ["grossProfit", "粗利益", true], ["sga", "販管費", true], ["operatingProfit", "営業利益", true]];

export default async function PLPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const [cy] = parts(todayJST());
  const year = Number((await searchParams).year) || cy;
  const start = year === 2026 ? "2026-11-01" : `${year}-01-01`;
  const months = year === 2026 ? 2 : 12;
  const d = await withUser(async (tx) => {
    const s = await plSeries(tx, start, months);
    const projects = await tx`select id, sheet_label from projects order by sheet_label`;
    const byProject = await Promise.all(projects.map(async (p) => ({ name: p.sheet_label as string, id: p.id as string, pl: await monthlyPL(tx, start, `${year}-12-31`, p.id) })));
    const byClient = await tx`select c.name, sum(r.amount)::bigint as v from revenue_entries r join projects p on p.id = r.project_id join clients c on c.id = p.client_id where r.status = 'confirmed' and r.recognized_on between ${start} and ${`${year}-12-31`} group by c.name order by 2 desc`;
    const budgets = await tx`select to_char(month,'YYYY-MM') as ym, item, sum(amount)::bigint as v from budgets where month between ${start} and ${`${year}-12-31`} and project_id is null group by 1, 2`;
    return { s, byProject: byProject.filter((x) => x.pl.sales || x.pl.projectCost), byClient, budgets };
  });
  const b = (ym: string, item: string) => d.budgets.find((x) => x.ym === ym && x.item === item);
  return (
    <div className="space-y-4">
      <PageHeader title="経営分析（PL）" description="経営管理用の損益（正式な会計帳簿ではありません）。売上は確定売上、費用は承認済みの経費と人件費（支給見込）で計算します。率は合計から計算します。" actions={<form className="flex gap-2"><Select name="year" defaultValue={year} className="w-32">{[cy - 1, cy, cy + 1].filter((y) => y >= 2026).map((y) => <option key={y} value={y}>{y}年</option>)}</Select><Button type="submit" variant="secondary">表示</Button></form>} />
      <Card title="営業利益の推移"><SeriesChart kind="composed" data={d.s.months.map((m) => ({ label: m.label, sales: m.pl.sales, cost: m.pl.projectCost, sga: m.pl.sga, op: m.pl.operatingProfit }))} series={[{ key: "sales", name: "売上高" }, { key: "cost", name: "現場原価", color: "#c2791b" }, { key: "sga", name: "販管費", color: "#7c5aa6" }, { key: "op", name: "営業利益", type: "line", color: "#2f7d6d" }]} /></Card>
      <Card title={`月次PL・年間PL（${year}年${year === 2026 ? "11月〜" : ""}）`}>
        <TableWrap><table className="data"><thead><tr><th>項目</th>{d.s.months.map((m) => <th key={m.ym} className="num">{m.label}</th>)}<th className="num">年間合計</th></tr></thead><tbody>
          {ROWS.map(([k, label, bold]) => <tr key={k} className={bold ? "font-bold" : ""}><td>{label}</td>{d.s.months.map((m) => <td key={m.ym} className={`num ${Number(m.pl[k]) < 0 ? "text-red-700" : ""}`}>{yen(Number(m.pl[k]))}</td>)}<td className="num">{yen(Number(d.s.total[k]))}</td></tr>)}
          <tr><td>粗利益率</td>{d.s.months.map((m) => <td key={m.ym} className="num">{pct(m.pl.grossMargin)}</td>)}<td className="num">{pct(d.s.total.grossMargin)}</td></tr>
          <tr><td>営業利益率</td>{d.s.months.map((m) => <td key={m.ym} className="num">{pct(m.pl.operatingMargin)}</td>)}<td className="num">{pct(d.s.total.operatingMargin)}</td></tr>
          {d.budgets.length > 0 && <tr className="text-slate-600"><td>売上予算との差</td>{d.s.months.map((m) => { const x = b(m.ym, "sales"); return <td key={m.ym} className="num">{x ? yen(m.pl.sales - Number(x.v)) : "-"}</td>; })}<td /></tr>}
        </tbody></table></TableWrap>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="現場別PL"><TableWrap><table className="data"><thead><tr><th>現場</th><th className="num">売上</th><th className="num">現場原価</th><th className="num">粗利益</th><th className="num">率</th></tr></thead><tbody>{d.byProject.map((p) => <tr key={p.id}><td><Link href={`/projects/${p.id}`} className="underline">{p.name}</Link></td><td className="num">{yen(p.pl.sales)}</td><td className="num">{yen(p.pl.projectCost)}</td><td className="num">{yen(p.pl.grossProfit)}</td><td className="num">{pct(p.pl.grossMargin)}</td></tr>)}</tbody></table></TableWrap></Card>
        <Card title="取引先別売上（確定）"><TableWrap><table className="data"><thead><tr><th>取引先</th><th className="num">売上</th></tr></thead><tbody>{d.byClient.map((c) => <tr key={c.name}><td>{c.name}</td><td className="num">{yen(Number(c.v))}</td></tr>)}</tbody></table></TableWrap></Card>
      </div>
      <Alert>人件費が0円の月は、「人件費」画面でまだ計算していない可能性があります。</Alert>
    </div>
  );
}
