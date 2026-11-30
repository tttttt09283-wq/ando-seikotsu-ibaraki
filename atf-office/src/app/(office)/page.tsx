import Link from "next/link";
import { withUser } from "@/lib/server/session";
import { PageHeader, Stat, Card } from "@/components/ui";
import { MonthPicker } from "@/components/month-picker";
import { pickMonth } from "@/lib/server/month";
import { monthlyPL, invoiceBalances, cashPosition, expectedSales } from "@/lib/server/services/finance";
import { yen, num } from "@/lib/format";
import { pct } from "@/lib/calc/pl";
import { todayJST } from "@/lib/calc/dates";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const m = pickMonth((await searchParams).month);
  const d = await withUser(async (tx) => {
    const pl = await monthlyPL(tx, m.start, m.end);
    const bal = await invoiceBalances(tx);
    const [c] = await tx`select
      (select coalesce(sum(man_days),0) from daily_reports where status = 'approved' and work_date between ${m.start} and ${m.end})::text as man_days,
      (select count(*) from projects where status = 'active')::int as active_projects,
      (select count(*) from daily_reports where status = 'pending')::int as pending_reports,
      (select count(*) from expenses where approval_status = 'pending')::int as pending_expenses,
      (select count(*) from expenses where payment_method = 'staff_advance' and approval_status = 'approved' and payment_status = 'unpaid')::int as advances,
      (select coalesce(sum(amount_incl),0) from expenses where approval_status <> 'rejected' and payment_status = 'unpaid')::bigint as unpaid,
      (select count(distinct d.project_id) from daily_reports d join projects p on p.id = d.project_id where p.contract_type = 'manday' and d.status = 'approved'
         and not exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id))::int as uninvoiced_projects,
      (select count(*) from revenue_entries where invoice_id is null and status = 'estimate')::int as uninvoiced_revenue,
      (select count(*) from sheet_sync_errors where not resolved)::int as sync_errors,
      (select count(*) from sync_conflicts where status = 'open')::int as conflicts,
      (select status from sheet_connections limit 1) as sync_status`;
    return { pl, bal, c, cash: await cashPosition(tx, todayJST()), expected: await expectedSales(tx, m.start, m.end) };
  });
  const overdue = d.bal.filter((b) => b.payStatus === "期限超過");
  const ar = d.bal.reduce((s, b) => s + Math.max(0, b.outstanding), 0);
  const todo = [
    { n: d.c.conflicts, label: "承認済データの変更など、確認が必要な変更", href: "/conflicts", tone: "red" },
    { n: d.c.sync_errors, label: "同期エラー（現場シートの入力ミス）", href: "/sync#errors", tone: "red" },
    { n: d.c.pending_reports, label: "未確認の日報", href: "/reports?status=pending", tone: "orange" },
    { n: d.c.pending_expenses, label: "未承認の経費", href: "/expenses?status=pending", tone: "orange" },
    { n: d.c.advances, label: "未精算の立替金", href: "/expenses#reimburse", tone: "orange" },
    { n: d.c.uninvoiced_projects + d.c.uninvoiced_revenue, label: "未発行の請求（請求できる日報・売上）", href: "/invoices/new", tone: "orange" },
    { n: overdue.length, label: "入金期限を過ぎた請求書", href: "/payments?filter=overdue", tone: "red" },
  ].filter((t) => t.n > 0);
  return (
    <div className="space-y-5">
      <PageHeader title="ホーム" description={`${m.label}の経営状況（経営管理用の数字です。正式な会計帳簿ではありません）`} actions={<MonthPicker ym={m.ym} />} />
      <Card title="次に対応すること">
        {todo.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {todo.map((t) => (
              <li key={t.href}><Link href={t.href} className={`flex items-center justify-between rounded-xl border-2 px-4 py-3 text-base font-bold hover:bg-slate-50 ${t.tone === "red" ? "border-red-300 text-red-800" : "border-orange-300 text-orange-800"}`}><span>{t.label}</span><span className="text-2xl">{t.n}件 →</span></Link></li>
            ))}
          </ul>
        ) : <p className="text-lg font-bold text-emerald-700">対応が必要な業務はありません。</p>}
        {d.c.sync_status === "error" && <p className="mt-3 font-bold text-red-700">スプレッドシートとの同期でエラーが出ています。<Link href="/sync" className="underline">連携画面</Link>を確認してください。</p>}
      </Card>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        <Stat label="今月の売上（確定）" value={yen(d.pl.sales)} sub={`見込（未請求分）${yen(d.expected)}`} href="/revenue" />
        <Stat label="現場原価" value={yen(d.pl.projectCost)} href={`/pl?month=${m.ym}`} />
        <Stat label="販管費" value={yen(d.pl.sga)} href={`/pl?month=${m.ym}`} />
        <Stat label="粗利益" value={yen(d.pl.grossProfit)} sub={`粗利益率 ${pct(d.pl.grossMargin)}`} tone={d.pl.grossProfit < 0 ? "red" : "green"} />
        <Stat label="営業利益" value={yen(d.pl.operatingProfit)} sub={`営業利益率 ${pct(d.pl.operatingMargin)}`} tone={d.pl.operatingProfit < 0 ? "red" : "green"} href={`/pl?month=${m.ym}`} />
        <Stat label="総人工数（承認済）" value={`${num(d.c.man_days)} 人工`} href={`/reports?month=${m.ym}`} />
        <Stat label="未入金額" value={yen(ar)} sub={overdue.length ? `期限超過 ${overdue.length}件` : undefined} tone={overdue.length ? "red" : "orange"} href="/payments" />
        <Stat label="未払金額" value={yen(Number(d.c.unpaid))} sub="立替の未精算を含む" tone="orange" href="/expenses" />
        <Stat label="現預金残高（推定）" value={yen(d.cash)} sub="期首残高＋入金−支払" href="/cash" />
        <Stat label="稼働中の現場" value={`${d.c.active_projects} 件`} href="/projects" />
      </div>
    </div>
  );
}
