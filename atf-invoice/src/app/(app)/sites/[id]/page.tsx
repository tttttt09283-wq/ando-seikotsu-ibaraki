import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card, Stat, LinkButton, TableWrap, Badge, Alert } from "@/components/ui";
import { InvoiceStatusBadge } from "@/components/badges";
import { listWorkLogs, sumWorkLogs, listInvoices } from "@/lib/services/queries";
import { yen, formatQuantity } from "@/lib/money";
import { SITE_STATUS, BILLING_STATUS } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function SiteDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const site = await prisma.site.findUnique({ where: { id }, include: { customer: true } });
  if (!site) notFound();
  const logs = await listWorkLogs({ siteId: id });
  const s = sumWorkLogs(logs);
  const billed = logs.filter((l) => l.billingStatus === "BILLED").reduce((a, l) => a + l.total, 0);
  const invoiceIds = [...new Set(logs.flatMap((l) => l.invoiceLinks.filter((x) => x.invoice.status !== "CANCELLED").map((x) => x.invoice.id)))];
  const invs = await listInvoices({ id: { in: invoiceIds } });
  return (
    <div className="space-y-4">
      <PageHeader
        title={site.name}
        description={<>{site.code}・<Link href={`/customers/${site.customerId}`} className="underline">{site.customer.name}</Link>・<Badge>{SITE_STATUS[site.status]}</Badge></>}
        actions={<><LinkButton href={`/worklogs/new?site=${site.id}`}>この現場の日報を入力</LinkButton><LinkButton href={`/sites/${site.id}/edit`} variant="secondary">編集</LinkButton></>}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="稼働日数" value={`${s.workDays}日`} />
        <Stat label="累計人工数" value={`${formatQuantity(s.manDaysX1000)}人工`} />
        <Stat label="人工売上（税抜）" value={yen(s.labor)} />
        <Stat label="交通費・高速・駐車場" value={yen(s.transport)} />
        <Stat label="材料費" value={yen(s.material)} />
        <Stat label="その他請求対象経費" value={yen(s.other)} />
        <Stat label="請求済み金額（税抜）" value={yen(billed)} tone="green" />
        <Stat label="未請求金額（税抜）" value={yen(s.total - billed)} tone={s.total - billed ? "orange" : undefined} />
      </div>
      {site.contractAmount ? <Alert>契約金額 {yen(site.contractAmount)} に対して、作業金額の累計は {yen(s.total)}（{Math.round((s.total / site.contractAmount) * 100)}%）です。</Alert> : null}
      <Alert>原価（仕入・外注費など）を登録していないため、利益は表示していません。上記は請求対象の金額です。</Alert>
      <Card title="基本情報">
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          {[["現場住所", site.address], ["工事内容", site.description], ["担当者", site.manager], ["工事開始日", site.startDate], ["終了予定日", site.endPlannedDate], ["完了日", site.completedDate], ["標準人工単価", site.unitPrice ? yen(site.unitPrice) : "取引先・会社の標準"], ["備考", site.notes]].map(([k, v]) => <div key={k}><dt className="text-xs font-bold text-slate-500">{k}</dt><dd>{v || "-"}</dd></div>)}
        </dl>
      </Card>
      <Card title="関連する請求書・入金状況">
        <TableWrap>
          <table className="data">
            <thead><tr><th>請求書番号</th><th>請求日</th><th className="num">請求額</th><th className="num">未入金</th><th>状況</th></tr></thead>
            <tbody>{invs.map((i) => <tr key={i.id}><td><Link href={`/invoices/${i.id}`} className="font-bold text-navy-700 hover:underline">{i.invoiceNumber ?? `下書き #${i.id}`}</Link></td><td>{i.issueDate}</td><td className="num">{yen(i.total)}</td><td className="num">{yen(i.bal.outstanding)}</td><td><InvoiceStatusBadge inv={i} /></td></tr>)}
            {!invs.length && <tr><td colSpan={5} className="text-center text-slate-500">まだありません</td></tr>}</tbody>
          </table>
        </TableWrap>
      </Card>
      <Card title="作業履歴">
        <TableWrap>
          <table className="data">
            <thead><tr><th>作業日</th><th>作業内容</th><th className="num">人工</th><th className="num">人工金額</th><th className="num">経費</th><th className="num">合計</th><th>請求</th></tr></thead>
            <tbody>{logs.map((l) => <tr key={l.id}><td><Link href={`/worklogs/${l.id}`} className="text-navy-700 hover:underline">{l.workDate}</Link></td><td>{l.description}</td><td className="num">{formatQuantity(l.manDaysX1000)}</td><td className="num">{yen(l.labor)}</td><td className="num">{yen(l.expenseSum)}</td><td className="num">{yen(l.total)}</td><td>{BILLING_STATUS[l.billingStatus]}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
