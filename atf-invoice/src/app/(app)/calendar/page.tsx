import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, Card, LinkButton, Badge, Alert } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { listWorkLogs, listInvoices } from "@/lib/services/queries";
import { yen, formatQuantity } from "@/lib/money";
import { todayJST, parts, monthStart, monthEnd, addMonths, weekday, daysInMonth, ymd, isBankHoliday, holidayName, dayOfMonth } from "@/lib/dates";
import { togglePlannedDayAction } from "@/app/actions";

export const dynamic = "force-dynamic";
const W = ["日", "月", "火", "水", "木", "金", "土"];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ ym?: string; d?: string }> }) {
  const sp = await searchParams;
  const today = todayJST();
  const [ty, tm] = parts(today);
  const [y, m] = sp.ym && /^\d{4}-\d{2}$/.test(sp.ym) ? sp.ym.split("-").map(Number) : [ty, tm];
  const ms = monthStart(y, m);
  const me = monthEnd(y, m);
  const logs = await listWorkLogs({ workDate: { gte: ms, lte: me } });
  const invs = await listInvoices({ status: { in: ["ISSUED", "ISSUING"] } });
  const pays = await prisma.payment.findMany({ where: { status: "ACTIVE", kind: "RECEIPT", paymentDate: { gte: ms, lte: me } }, include: { customer: true } });
  const customers = await prisma.customer.findMany({ where: { deletedAt: null, status: "ACTIVE" } });
  const planned = new Set((await prisma.plannedWorkDay.findMany({ where: { date: { gte: ms, lte: me } } })).map((p) => p.date));
  const [py, pm] = addMonths(y, m, -1);
  const [ny, nm] = addMonths(y, m, 1);
  const first = weekday(ms);
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysInMonth(y, m) }, (_, i) => ymd(y, m, i + 1))];
  while (cells.length % 7) cells.push(null);
  const sel = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today >= ms && today <= me ? today : ms;
  const dayInfo = (d: string) => ({
    logs: logs.filter((l) => l.workDate === d),
    issued: invs.filter((i) => i.issueDate === d),
    due: invs.filter((i) => i.dueDate === d),
    paid: pays.filter((p) => p.paymentDate === d),
    closing: customers.filter((c) => dayOfMonth(y, m, c.closingDay) === d),
  });
  const info = dayInfo(sel);
  const ymStr = (a: number, b: number) => `${a}-${String(b).padStart(2, "0")}`;
  return (
    <div className="space-y-4">
      <PageHeader title={`カレンダー ${y}年${m}月`} actions={<><LinkButton href={`/calendar?ym=${ymStr(py, pm)}`} variant="secondary">← 前の月</LinkButton><LinkButton href="/calendar" variant="ghost">今月</LinkButton><LinkButton href={`/calendar?ym=${ymStr(ny, nm)}`} variant="secondary">次の月 →</LinkButton></>} />
      <div className="flex flex-wrap gap-2 text-xs"><Badge tone="navy">作業</Badge><Badge tone="blue">請求書発行</Badge><Badge tone="gray">締め日</Badge><Badge tone="orange">支払期限（入金予定）</Badge><Badge tone="green">入金</Badge><Badge tone="red">稼働予定日なのに日報なし</Badge></div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="overflow-x-auto">
          <div className="grid min-w-[700px] grid-cols-7 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200">
            {W.map((w, i) => <div key={w} className={`bg-navy-50 py-1 text-center text-sm font-bold ${i === 0 ? "text-red-700" : i === 6 ? "text-blue-700" : "text-navy-700"}`}>{w}</div>)}
            {cells.map((d, i) => {
              if (!d) return <div key={i} className="min-h-28 bg-slate-50" />;
              const x = dayInfo(d);
              const hol = isBankHoliday(d);
              const md = x.logs.reduce((s, l) => s + l.manDaysX1000, 0);
              const missing = planned.has(d) && !x.logs.length && d <= today;
              const dueAmt = x.due.reduce((s, i2) => s + i2.bal.outstanding, 0);
              return (
                <Link key={d} href={`/calendar?ym=${ymStr(y, m)}&d=${d}`} className={`min-h-28 bg-white p-1.5 text-xs hover:bg-navy-50 ${d === sel ? "ring-2 ring-inset ring-navy-500" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className={`font-bold ${d === today ? "rounded-full bg-navy-700 px-1.5 text-white" : hol ? "text-red-700" : ""}`}>{Number(d.slice(8))}</span>
                    {planned.has(d) && <span className="text-[10px] text-slate-500">予定</span>}
                  </div>
                  {holidayName(d) && <div className="truncate text-[10px] text-red-600">{holidayName(d)}</div>}
                  {x.logs.length > 0 && <div className="mt-0.5 truncate rounded bg-navy-700 px-1 text-white">{formatQuantity(md)}人工 {x.logs[0].site?.name ?? ""}{x.logs.length > 1 ? ` 他${x.logs.length - 1}` : ""}</div>}
                  {x.issued.length > 0 && <div className="mt-0.5 truncate rounded bg-blue-100 px-1 text-blue-900">発行 {x.issued.length}件</div>}
                  {x.closing.length > 0 && <div className="mt-0.5 truncate rounded bg-slate-100 px-1">締め {x.closing.map((c) => c.name).join("・")}</div>}
                  {dueAmt > 0 && <div className="mt-0.5 truncate rounded bg-orange-100 px-1 text-orange-900">期限 {yen(dueAmt)}</div>}
                  {x.paid.length > 0 && <div className="mt-0.5 truncate rounded bg-emerald-100 px-1 text-emerald-900">入金 {yen(x.paid.reduce((s, p) => s + p.amount, 0))}</div>}
                  {missing && <div className="mt-0.5 rounded bg-red-100 px-1 font-bold text-red-800">日報未入力</div>}
                </Link>
              );
            })}
          </div>
        </div>
        <Card title={`${sel}（${W[weekday(sel)]}）${holidayName(sel) ? " " + holidayName(sel) : ""}`}>
          <div className="space-y-3 text-sm">
            <div>
              <h3 className="font-bold">作業</h3>
              {info.logs.length ? <ul>{info.logs.map((l) => <li key={l.id}><Link href={`/worklogs/${l.id}`} className="underline">{l.customer.name} {l.site?.name}</Link> {formatQuantity(l.manDaysX1000)}人工 {yen(l.total)}</li>)}</ul> : <p className="text-slate-500">日報はありません{isBankHoliday(sel) ? "（休日）" : ""}</p>}
              <LinkButton href={`/worklogs/new?date=${sel}`} size="sm" variant="secondary" className="mt-1">この日の日報を入力</LinkButton>
            </div>
            {info.issued.length > 0 && <div><h3 className="font-bold">請求書発行</h3><ul>{info.issued.map((i) => <li key={i.id}><Link href={`/invoices/${i.id}`} className="underline">{i.invoiceNumber}</Link> {i.billToName} {yen(i.total)}</li>)}</ul></div>}
            {info.closing.length > 0 && <div><h3 className="font-bold">締め日の取引先</h3><p>{info.closing.map((c) => c.name).join("、")}</p></div>}
            {info.due.length > 0 && <div><h3 className="font-bold">支払期限（入金予定）</h3><ul>{info.due.map((i) => <li key={i.id}><Link href={`/invoices/${i.id}`} className="underline">{i.invoiceNumber}</Link> {i.billToName} 未入金 {yen(i.bal.outstanding)}</li>)}</ul></div>}
            {info.paid.length > 0 && <div><h3 className="font-bold">入金</h3><ul>{info.paid.map((p) => <li key={p.id}><Link href={`/payments/${p.id}`} className="underline">{p.customer?.name}</Link> {yen(p.amount)}</li>)}</ul></div>}
            <ActionForm action={togglePlannedDayAction}>
              <input type="hidden" name="date" value={sel} />
              <SubmitButton variant="ghost" size="sm">{planned.has(sel) ? "稼働予定日を解除" : "この日を稼働予定日にする"}</SubmitButton>
            </ActionForm>
          </div>
        </Card>
      </div>
      <Alert>休日や予定のない日は「未入力」として扱いません。稼働予定日に設定した日だけ、日報がないと「日報未入力」と表示します。</Alert>
    </div>
  );
}
