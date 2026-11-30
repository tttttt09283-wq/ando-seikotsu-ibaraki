import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PageHeader, LinkButton, TableWrap, Badge, Empty, Select, Button, Input, Stat } from "@/components/ui";
import { InvoiceStatusBadge } from "@/components/badges";
import { listInvoices, sumInvoices } from "@/lib/services/queries";
import { getSettings } from "@/lib/services/settings";
import { yen } from "@/lib/money";
import { fiscalYearRange, monthStart, monthEnd, todayJST, parts } from "@/lib/dates";
import { ISSUE_STATUS } from "@/lib/labels";
import { PAY_STATUS_LABEL } from "@/lib/payment-status";

export const dynamic = "force-dynamic";

type SP = { fy?: string; ym?: string; customer?: string; site?: string; q?: string; min?: string; max?: string; status?: string; send?: string; pay?: string; dueFrom?: string; dueTo?: string; overdue?: string };

export default async function Invoices({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await getSettings();
  const where: Prisma.InvoiceWhereInput = {};
  const and: Prisma.InvoiceWhereInput[] = [];
  if (sp.fy && /^\d{4}$/.test(sp.fy)) { const r = fiscalYearRange(Number(sp.fy), s.fiscalStartMonth); and.push({ issueDate: { gte: r.start, lte: r.end } }); }
  if (sp.ym && /^\d{4}-\d{2}$/.test(sp.ym)) { const [y, m] = sp.ym.split("-").map(Number); and.push({ issueDate: { gte: monthStart(y, m), lte: monthEnd(y, m) } }); }
  if (Number(sp.customer)) and.push({ customerId: Number(sp.customer) });
  if (sp.site) and.push({ items: { some: { siteName: { contains: sp.site } } } });
  if (sp.q) and.push({ OR: [{ invoiceNumber: { contains: sp.q } }, { subject: { contains: sp.q } }, { billToName: { contains: sp.q } }] });
  if (sp.min) and.push({ total: { gte: Number(sp.min) || 0 } });
  if (sp.max) and.push({ total: { lte: Number(sp.max) || 0 } });
  if (sp.status) and.push({ status: sp.status });
  if (sp.send) and.push({ sendStatus: sp.send });
  if (sp.dueFrom) and.push({ dueDate: { gte: sp.dueFrom } });
  if (sp.dueTo) and.push({ dueDate: { lte: sp.dueTo } });
  if (and.length) where.AND = and;
  let rows = await listInvoices(where);
  if (sp.pay) rows = rows.filter((r) => r.status !== "DRAFT" && r.status !== "CANCELLED" && r.bal.payStatus === sp.pay);
  if (sp.overdue) rows = rows.filter((r) => r.bal.overdue);
  const t = sumInvoices(rows);
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const [ty] = parts(todayJST());
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="space-y-4">
      <PageHeader
        title="請求書一覧"
        actions={<><LinkButton href="/invoices/new">＋ 新規作成</LinkButton><LinkButton href="/invoices/bulk" variant="secondary">月末一括作成</LinkButton><a href={`/api/invoices/zip?${qs}`} className="inline-flex h-11 items-center rounded-lg border border-navy-200 bg-white px-4 font-bold text-navy-700 hover:bg-navy-50">表示中のPDFをZIPで一括出力</a></>}
      />
      <form className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
        <Select name="fy" defaultValue={sp.fy ?? ""}><option value="">年度：すべて</option>{Array.from({ length: 6 }, (_, i) => ty - i).map((y) => <option key={y} value={y}>{y}年度</option>)}</Select>
        <Input type="month" name="ym" defaultValue={sp.ym ?? ""} aria-label="年月" />
        <Select name="customer" defaultValue={sp.customer ?? ""}><option value="">取引先：すべて</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Input name="site" defaultValue={sp.site ?? ""} placeholder="現場名" />
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="請求書番号・件名" />
        <div className="flex gap-1"><Input name="min" defaultValue={sp.min ?? ""} placeholder="金額 下限" inputMode="numeric" /><Input name="max" defaultValue={sp.max ?? ""} placeholder="上限" inputMode="numeric" /></div>
        <Select name="status" defaultValue={sp.status ?? ""}><option value="">発行状況：すべて</option>{Object.entries(ISSUE_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select name="send" defaultValue={sp.send ?? ""}><option value="">送付状況：すべて</option><option value="UNSENT">未送付</option><option value="SENT">送付済み</option></Select>
        <Select name="pay" defaultValue={sp.pay ?? ""}><option value="">入金状況：すべて</option>{Object.entries(PAY_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <div className="flex items-center gap-1"><Input type="date" name="dueFrom" defaultValue={sp.dueFrom ?? ""} aria-label="支払期限（から）" /><span>〜</span><Input type="date" name="dueTo" defaultValue={sp.dueTo ?? ""} aria-label="支払期限（まで）" /></div>
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="overdue" value="1" defaultChecked={!!sp.overdue} className="h-5 w-5" />期限超過のみ</label>
        <div className="flex gap-2"><Button type="submit">検索</Button><LinkButton href="/invoices" variant="ghost">条件クリア</LinkButton></div>
      </form>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="件数（発行済み）" value={`${t.count}件`} sub={`表示 ${rows.length}件`} />
        <Stat label="税込請求額" value={yen(t.billed)} />
        <Stat label="入金額（充当）" value={yen(t.paid)} tone="green" />
        <Stat label="未入金残高" value={yen(t.outstanding)} tone="orange" sub={t.overdue ? `うち期限超過 ${yen(t.overdue)}` : undefined} />
      </div>
      {!rows.length ? <Empty title="該当する請求書がありません" /> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>入金</th><th>請求書番号</th><th>請求日</th><th>取引先</th><th>件名・対象期間</th><th className="num">税込請求額</th><th>支払期限</th><th>発行</th><th>送付</th><th className="num">入金額</th><th className="num">未入金残高</th><th>入金状況</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const canPay = r.status === "ISSUED" && r.bal.outstanding > 0;
                return (
                  <tr key={r.id} className={r.status === "CANCELLED" ? "text-slate-400" : ""}>
                    <td>{canPay ? <Link href={`/payments/new?invoice=${r.id}`} aria-label={`${r.invoiceNumber}の入金を確認`} className="inline-flex h-7 w-7 items-center justify-center rounded border-2 border-slate-400 hover:border-emerald-600 hover:bg-emerald-50" title="入金チェック" /> : r.bal.payStatus === "PAID" && r.status === "ISSUED" ? <span className="inline-flex h-7 w-7 items-center justify-center rounded bg-emerald-600 font-bold text-white" title="入金済み">✓</span> : null}</td>
                    <td className="whitespace-nowrap"><Link href={`/invoices/${r.id}`} className="font-bold text-navy-700 hover:underline">{r.invoiceNumber ?? `下書き #${r.id}`}</Link>{r.version > 1 && <span className="ml-1 text-xs">v{r.version}</span>}</td>
                    <td className="whitespace-nowrap">{r.issueDate}</td>
                    <td>{r.customer.name}</td>
                    <td><div>{r.subject}</div>{(r.periodStart || r.periodEnd) && <div className="text-xs text-slate-500">{r.periodStart}〜{r.periodEnd}</div>}</td>
                    <td className="num font-bold">{yen(r.total)}</td>
                    <td className={`whitespace-nowrap ${r.bal.overdue ? "font-bold text-red-700" : ""}`}>{r.dueDate ?? "-"}</td>
                    <td><Badge tone={r.status === "ISSUED" ? "navy" : r.status === "ISSUING" ? "red" : "gray"}>{ISSUE_STATUS[r.status]}</Badge></td>
                    <td>{r.status === "ISSUED" && <Badge tone={r.sendStatus === "SENT" ? "green" : "orange"}>{r.sendStatus === "SENT" ? "送付済み" : "未送付"}</Badge>}</td>
                    <td className="num">{r.bal.paid ? yen(r.bal.paid) : "-"}</td>
                    <td className="num">{r.bal.outstanding ? yen(r.bal.outstanding) : "-"}</td>
                    <td>{r.status !== "DRAFT" && <InvoiceStatusBadge inv={r} />}</td>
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
