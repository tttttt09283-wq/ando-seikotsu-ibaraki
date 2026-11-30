import { PageHeader, Card, Stat, Select, Button, TableWrap, Alert } from "@/components/ui";
import { SeriesChart, ShareChart, HBarChart } from "@/components/charts";
import { monthlySeries, periodSummary, siteBilled } from "@/lib/services/analytics";
import { getSettings } from "@/lib/services/settings";
import { prisma } from "@/lib/db";
import { yen, formatQuantity } from "@/lib/money";
import { todayJST, parts, monthStart, monthEnd, fiscalYearRange, fiscalYearOf, addMonths } from "@/lib/dates";

export const dynamic = "force-dynamic";

const pct = (v: number | null) => (v === null ? "算出不可" : `${(v * 100).toFixed(1)}%`);

export default async function Analytics({ searchParams }: { searchParams: Promise<{ fy?: string; month?: string; tax?: string; customer?: string }> }) {
  const sp = await searchParams;
  const s = await getSettings();
  const today = todayJST();
  const fy = Number(sp.fy) || fiscalYearOf(today, s.fiscalStartMonth);
  const fr = fiscalYearRange(fy, s.fiscalStartMonth);
  const taxExcl = sp.tax === "excl";
  const customerId = Number(sp.customer) || undefined;
  const series = await monthlySeries([fy, s.fiscalStartMonth], 12, { taxExcl, customerId });
  const prev = await monthlySeries([fy - 1, s.fiscalStartMonth], 12, { taxExcl, customerId });
  const targets = await prisma.salesTarget.findMany({ where: { year: fy } });
  const annualTarget = targets.find((t) => t.month === 0)?.amount ?? null;
  const data = series.map((p, i) => ({ ...p, prev: prev[i].billed, achieve: p.target ? Math.round((p.billed / p.target) * 1000) / 10 : null }));
  const yBilled = series.reduce((a, p) => a + p.billed, 0);
  const yPrev = prev.reduce((a, p) => a + p.billed, 0);
  const yReceived = series.reduce((a, p) => a + p.received, 0);
  const year = await periodSummary(fr.start, fr.end, { customerId });
  const [ty, tm] = parts(today);
  const mSel = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month.split("-").map(Number) : [ty, tm];
  const ms = monthStart(mSel[0], mSel[1]);
  const me = monthEnd(mSel[0], mSel[1]);
  const month = await periodSummary(ms, me, { customerId });
  const mSites = await siteBilled(ms, me, customerId);
  const ySites = await siteBilled(fr.start, fr.end, customerId);
  const unbilled = await prisma.workLog.findMany({ where: { deletedAt: null, billingStatus: { not: "BILLED" }, workDate: { lte: me }, ...(customerId ? { customerId } : {}) }, include: { expenses: true } });
  const unbilledAmt = unbilled.reduce((a, w) => a + Math.round((w.manDaysX1000 * w.unitPrice) / 1000) + w.expenses.reduce((b, e) => b + e.amount, 0), 0);
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const monthOpts: string[] = [];
  for (let k = -24; k <= 1; k++) { const [yy, mm] = addMonths(ty, tm, k); monthOpts.push(`${yy}-${String(mm).padStart(2, "0")}`); }
  const tl = taxExcl ? "税抜" : "税込";
  return (
    <div className="space-y-4">
      <PageHeader title="売上分析" description="請求日基準（請求額）・作業日基準（日報）・入金日基準（実入金）を分けて集計しています。請求額は会計上の売上・利益と同じではありません。" />
      <form className="flex flex-wrap gap-2">
        <Select name="fy" defaultValue={fy} className="w-36">{Array.from({ length: 6 }, (_, i) => ty - i + 1).map((y) => <option key={y} value={y}>{y}年度</option>)}</Select>
        <Select name="month" defaultValue={`${mSel[0]}-${String(mSel[1]).padStart(2, "0")}`} className="w-40">{monthOpts.map((v) => <option key={v} value={v}>{v.replace("-", "年")}月（月間）</option>)}</Select>
        <Select name="tax" defaultValue={sp.tax ?? "incl"} className="w-32"><option value="incl">税込で表示</option><option value="excl">税抜で表示</option></Select>
        <Select name="customer" defaultValue={sp.customer ?? ""} className="w-48"><option value="">すべての取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Button type="submit" variant="secondary">表示</Button>
      </form>

      <h2 className="text-lg font-bold text-navy-700">{mSel[0]}年{mSel[1]}月（月間）</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label={`月間請求額（${tl}）`} value={yen(taxExcl ? month.totals.billedTaxExcl : month.totals.billed)} />
        <Stat label="月間入金額（入金日基準）" value={yen(month.received)} tone="green" />
        <Stat label="未請求の作業金額（税抜・月末まで）" value={yen(unbilledAmt)} tone="orange" />
        <Stat label="未入金残高（今月請求分）" value={yen(month.totals.outstanding)} tone="orange" />
        <Stat label="人工売上（作業日基準・税抜）" value={yen(month.work.labor)} />
        <Stat label="交通費等の請求対象額" value={yen(month.work.transport)} />
        <Stat label="材料費" value={yen(month.work.material)} />
        <Stat label="その他経費" value={yen(month.work.other)} />
        <Stat label="稼働日数" value={`${month.work.workDays}日`} />
        <Stat label="人工数" value={formatQuantity(month.work.manDaysX1000)} />
        <Stat label="1稼働日あたりの請求額（税抜）" value={month.perWorkDay === null ? "算出不可" : yen(month.perWorkDay)} />
        <Stat label="平均人工単価" value={month.avgUnitPrice === null ? "算出不可" : yen(month.avgUnitPrice)} />
        <Stat label="入金率（今月請求分）" value={pct(month.collectionRate)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="取引先別請求額（月間）"><HBarChart data={month.byCustomer} /></Card>
        <Card title="現場別請求額（月間・税抜）"><HBarChart data={mSites} /></Card>
      </div>

      <h2 className="text-lg font-bold text-navy-700">{fy}年度（{fr.start}〜{fr.end}）</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label={`年間請求額（${tl}）`} value={yen(yBilled)} sub={`前年 ${yen(yPrev)}・前年比 ${yPrev ? ((yBilled / yPrev) * 100).toFixed(1) + "%" : "算出不可"}`} />
        <Stat label="年間入金額（入金日基準）" value={yen(yReceived)} tone="green" />
        <Stat label="年間稼働日数" value={`${year.work.workDays}日`} />
        <Stat label="年間人工数" value={formatQuantity(year.work.manDaysX1000)} />
        <Stat label="月平均請求額" value={yen(Math.round(yBilled / 12))} />
        <Stat label="入金率（年度請求分）" value={pct(year.collectionRate)} />
        {annualTarget !== null && <Stat label="年間目標・達成率" value={`${((yBilled / annualTarget) * 100).toFixed(1)}%`} sub={`目標 ${yen(annualTarget)}・残り ${yen(Math.max(0, annualTarget - yBilled))}`} tone={yBilled >= annualTarget ? "green" : "orange"} />}
      </div>
      {annualTarget === null && <Alert>売上目標は「設定 → 売上目標」で月別・年間を登録できます。</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`月別推移（請求・入金・作業）`}>
          <SeriesChart kind="bar" data={data} series={[{ key: "billed", name: `請求額（${tl}）` }, { key: "received", name: "入金額", color: "#2f7d6d" }, { key: "work", name: "作業金額（税抜）", color: "#c2791b" }]} />
        </Card>
        <Card title="前年同月との比較">
          <SeriesChart kind="line" data={data} series={[{ key: "billed", name: `${fy}年度` }, { key: "prev", name: `${fy - 1}年度`, color: "#9ca3af" }]} />
        </Card>
        <Card title="目標と実績"><SeriesChart kind="composed" data={data} series={[{ key: "billed", name: "実績" }, { key: "target", name: "目標", type: "line", color: "#b4475b" }]} /></Card>
        <Card title="取引先別 年間請求額・構成比"><ShareChart data={year.byCustomer} /></Card>
        <Card title="現場別 年間請求額（税抜）" className="lg:col-span-2"><HBarChart data={ySites} /></Card>
      </div>
      <Card title="月別一覧">
        <TableWrap>
          <table className="data">
            <thead><tr><th>月</th><th className="num">請求額（{tl}）</th><th className="num">前年同月</th><th className="num">前年比</th><th className="num">目標</th><th className="num">達成率</th><th className="num">目標までの残額</th><th className="num">入金額</th><th className="num">作業金額</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.ym}><td>{d.ym}</td><td className="num">{yen(d.billed)}</td><td className="num">{yen(d.prev)}</td><td className="num">{d.prev ? `${((d.billed / d.prev) * 100).toFixed(1)}%` : "算出不可"}</td><td className="num">{d.target === null ? "-" : yen(d.target)}</td><td className="num">{d.achieve === null ? "-" : `${d.achieve}%`}</td><td className="num">{d.target === null ? "-" : yen(Math.max(0, d.target - d.billed))}</td><td className="num">{yen(d.received)}</td><td className="num">{yen(d.work)}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
