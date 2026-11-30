import Link from "next/link";
import { PencilLine, FilePlus2, Layers, Wallet, UserPlus } from "lucide-react";
import { Card, Stat, PageHeader, LinkButton, Badge, Select, Button } from "@/components/ui";
import { SeriesChart, ShareChart, HBarChart } from "@/components/charts";
import { ActionForm, SubmitButton } from "@/components/client";
import { dashboardData, monthlySeries, siteBilled, groupBy } from "@/lib/services/analytics";
import { buildNotices } from "@/lib/services/notices";
import { lastBackup } from "@/lib/services/backup";
import { prisma } from "@/lib/db";
import { yen, formatQuantity } from "@/lib/money";
import { todayJST, parts, monthStart, monthEnd, nowJSTString, addMonths } from "@/lib/dates";
import { dismissNoticeAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ym?: string; customer?: string }> }) {
  const sp = await searchParams;
  const today = todayJST();
  const [ty, tm] = parts(today);
  const [y, m] = sp.ym && /^\d{4}-\d{2}$/.test(sp.ym) ? sp.ym.split("-").map(Number) : [ty, tm];
  const customerId = Number(sp.customer) || undefined;
  const d = await dashboardData(y, m, customerId);
  const series = await monthlySeries([y, 1], 12, { customerId });
  const prev = await monthlySeries([y - 1, 1], 12, { customerId });
  const compare = series.map((s, i) => ({ label: s.label, 今年: s.billed, 前年: prev[i].billed }));
  const yearly: { label: string; billed: number }[] = [];
  for (let k = 4; k >= 0; k--) {
    const ys = await monthlySeries([y - k, 1], 12, { customerId });
    yearly.push({ label: `${y - k}年`, billed: ys.reduce((s, p) => s + p.billed, 0) });
  }
  const yearInvoices = d.all.filter((i) => i.issueDate >= monthStart(y, 1) && i.issueDate <= monthEnd(y, 12));
  const byCustomer = groupBy(yearInvoices, (i) => i.customer.name, (i) => i.total);
  const bySite = await siteBilled(monthStart(y, 1), monthEnd(y, 12), customerId);
  const notices = await buildNotices(today);
  const lb = await lastBackup();
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" }, select: { id: true, name: true } });
  const months: string[] = [];
  for (let k = -24; k <= 2; k++) {
    const [yy, mm] = addMonths(ty, tm, k);
    months.push(`${yy}-${String(mm).padStart(2, "0")}`);
  }
  const ym = `${y}-${String(m).padStart(2, "0")}`;
  const tone = { red: "red", orange: "orange", blue: "blue", gray: "gray" } as const;
  return (
    <div className="space-y-5">
      <PageHeader
        title="ホーム"
        description={<>今日：{today}　最終バックアップ：{lb ? nowJSTString(lb.createdAt) : <span className="font-bold text-red-700">未実施</span>}</>}
        actions={
          <form className="flex flex-wrap gap-2">
            <Select name="ym" defaultValue={ym} className="w-36">{months.map((v) => <option key={v} value={v}>{v.replace("-", "年")}月</option>)}</Select>
            <Select name="customer" defaultValue={customerId ?? ""} className="w-44"><option value="">すべての取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Button type="submit" variant="secondary">表示</Button>
          </form>
        }
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <LinkButton href="/worklogs/new" size="lg" className="col-span-2 sm:col-span-1"><PencilLine />今日の日報を入力</LinkButton>
        <LinkButton href="/invoices/new" size="lg" variant="secondary"><FilePlus2 />新規請求書</LinkButton>
        <LinkButton href="/invoices/bulk" size="lg" variant="secondary"><Layers />月末一括請求</LinkButton>
        <LinkButton href="/payments" size="lg" variant="secondary"><Wallet />入金チェック</LinkButton>
        <LinkButton href="/customers/new" size="lg" variant="secondary"><UserPlus />取引先追加</LinkButton>
      </div>
      {notices.length > 0 && (
        <Card title={`お知らせ（${notices.length}件）`}>
          <ul className="divide-y divide-slate-100">
            {notices.slice(0, 12).map((n) => (
              <li key={n.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={n.href} className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
                  <Badge tone={tone[n.level]}>{n.title}</Badge>
                  <span className="truncate text-sm">{n.body}</span>
                </Link>
                <ActionForm action={dismissNoticeAction}><input type="hidden" name="key" value={n.key} /><SubmitButton variant="ghost" size="sm">非表示</SubmitButton></ActionForm>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">お知らせは画面を開いたときに計算して表示します。アプリを止めている間は通知されません。</p>
        </Card>
      )}
      <div>
        <h2 className="mb-2 font-bold text-navy-700">{y}年{m}月の状況</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Stat label="今月の請求総額（税込）" value={yen(d.monthBilled)} sub={`発行 ${d.monthCount}件`} href={`/invoices?ym=${ym}`} />
          <Stat label="今月の入金総額（実入金）" value={yen(d.monthReceived)} tone="green" sub="入金日基準" href="/payments" />
          <Stat label="今月請求分の未入金額" value={yen(d.monthOutstanding)} tone="orange" />
          <Stat label="未入金残高（全期間）" value={yen(d.outstandingAll)} tone="orange" href="/payments?filter=unpaid" />
          <Stat label="支払期限超過" value={yen(d.overdueAll)} tone={d.overdueAll ? "red" : undefined} href="/payments?filter=overdue" />
          <Stat label="未請求の日報" value={`${d.unbilledCount}件`} sub={`作業金額 ${yen(d.unbilledAmount)}（税抜）`} href="/worklogs?billing=UNBILLED" />
          <Stat label="今月の入金予定（残り）" value={yen(d.expectedThisMonth)} sub={`来月 ${yen(d.expectedNextMonth)}`} />
          <Stat label="今後30日間の入金予定" value={yen(d.expected30)} sub="期限超過分は含みません" />
          <Stat label="稼働日数・人工数（今月）" value={`${d.workDays}日 / ${formatQuantity(d.manDaysX1000)}人工`} />
          <Stat label={`${y}年 請求／入金`} value={yen(d.yearBilled)} sub={`入金 ${yen(d.yearReceived)}・入金率 ${d.collectionRate === null ? "算出不可" : (d.collectionRate * 100).toFixed(1) + "%"}`} />
        </div>
        <p className="mt-2 text-xs text-slate-500">請求額は発行済みの請求書の税込金額です。入金額は実際に受け取った金額（入金日基準）で、請求額とは別に数えています。入金率＝その年に発行した請求書への入金充当額 ÷ 請求額。</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={`月別 請求額・入金額（${y}年）`}>
          <SeriesChart kind="composed" data={series} series={[{ key: "billed", name: "請求額（税込）" }, { key: "received", name: "入金額", color: "#2f7d6d" }, { key: "outstandingEnd", name: "月末未入金残高", type: "line", color: "#c2791b" }]} />
        </Card>
        <Card title="前年との比較（請求額）">
          <SeriesChart kind="line" data={compare} series={[{ key: "今年", name: `${y}年` }, { key: "前年", name: `${y - 1}年`, color: "#9ca3af" }]} />
        </Card>
        <Card title="取引先別 請求額・構成比（年間）"><ShareChart data={byCustomer} /></Card>
        <Card title="現場別 請求額（年間・税抜）"><HBarChart data={bySite} /></Card>
        <Card title="年間請求額の推移"><SeriesChart kind="bar" data={yearly} series={[{ key: "billed", name: "年間請求額" }]} /></Card>
        <Card title="未入金残高の推移（月末時点）"><SeriesChart kind="line" data={series} series={[{ key: "outstandingEnd", name: "未入金残高", color: "#c2791b" }]} /></Card>
      </div>
    </div>
  );
}
