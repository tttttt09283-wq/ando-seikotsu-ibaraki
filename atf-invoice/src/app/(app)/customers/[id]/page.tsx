import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card, Stat, LinkButton, TableWrap, Badge } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { InvoiceStatusBadge } from "@/components/badges";
import { listInvoices, listWorkLogs, paymentsWithUnapplied, sumInvoices } from "@/lib/services/queries";
import { yen, formatQuantity } from "@/lib/money";
import { termsLabel, todayJST, parts, monthStart, monthEnd } from "@/lib/dates";
import { SEND_METHOD, SITE_STATUS, BILLING_STATUS, PAY_METHOD } from "@/lib/labels";
import { toggleCustomerAction, deleteCustomerAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const c = await prisma.customer.findUnique({ where: { id }, include: { aliases: true, sites: { where: { deletedAt: null }, orderBy: { id: "desc" } } } });
  if (!c) notFound();
  const today = todayJST();
  const [y, m] = parts(today);
  const invs = await listInvoices({ customerId: id, status: { not: "DRAFT" } });
  const issued = invs.filter((i) => i.status !== "CANCELLED");
  const t = sumInvoices(issued);
  const mt = sumInvoices(issued.filter((i) => i.issueDate >= monthStart(y, m) && i.issueDate <= monthEnd(y, m)));
  const yt = sumInvoices(issued.filter((i) => i.issueDate >= monthStart(y, 1) && i.issueDate <= monthEnd(y, 12)));
  const pays = await paymentsWithUnapplied({ customerId: id });
  const logs = await listWorkLogs({ customerId: id });
  const files = await prisma.fileRecord.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 30 });
  const hasHistory = invs.length > 0 || logs.length > 0;
  return (
    <div className="space-y-4">
      <PageHeader
        title={`${c.name} ${c.honorific}`}
        description={<>{c.code}・{termsLabel(c)}・送付：{SEND_METHOD[c.sendMethod]}・振込手数料：{c.transferFeeBearer === "CUSTOMER" ? "先方負担" : "当方負担"}{c.status !== "ACTIVE" && <Badge className="ml-2">取引停止</Badge>}</>}
        actions={
          <>
            <LinkButton href={`/invoices/new?customer=${c.id}`}>請求書を作成</LinkButton>
            <LinkButton href={`/customers/${c.id}/edit`} variant="secondary">編集</LinkButton>
            <ConfirmAction action={toggleCustomerAction} fields={{ id: c.id, active: c.status === "ACTIVE" ? "0" : "1" }} label={c.status === "ACTIVE" ? "取引停止にする" : "取引中に戻す"} title="取引状態の変更" body={c.status === "ACTIVE" ? "取引停止にすると、日報入力・請求書作成の候補に表示されなくなります。過去の請求書・履歴は残ります。" : "取引中に戻します。"} />
            {!hasHistory && <ConfirmAction action={deleteCustomerAction} fields={{ id: c.id }} label="削除" title="取引先の削除" body="請求書・日報がない取引先なので削除できます。" danger />}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="未入金残高" value={yen(t.outstanding)} tone="orange" />
        <Stat label="期限超過金額" value={yen(t.overdue)} tone={t.overdue ? "red" : undefined} />
        <Stat label="今月の請求額" value={yen(mt.billed)} />
        <Stat label={`${y}年の請求額`} value={yen(yt.billed)} />
        <Stat label="累計請求額" value={yen(t.billed)} />
        <Stat label="累計入金額（充当）" value={yen(t.paid)} tone="green" />
      </div>
      <Card title="基本情報">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[["フリガナ", c.nameKana], ["担当者", c.contactName], ["住所", `${c.postalCode ? "〒" + c.postalCode + " " : ""}${c.address}`], ["電話", c.phone], ["メール", c.email], ["LINE送付先", c.lineTarget], ["銀行振込人名", c.payerName], ["振込人名の別名", c.aliases.map((a) => a.alias).join("、")], ["標準人工単価", c.defaultUnitPrice ? yen(c.defaultUnitPrice) : "会社の標準"], ["標準税率", `${c.defaultTaxRate}%`], ["備考", c.notes]].map(([k, v]) => (
            <div key={k}><dt className="text-xs font-bold text-slate-500">{k}</dt><dd className="whitespace-pre-wrap">{v || "-"}</dd></div>
          ))}
        </dl>
      </Card>
      <Card title="請求書の発行履歴" actions={<LinkButton href={`/invoices?customer=${c.id}`} variant="secondary" size="sm">一覧で見る</LinkButton>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>請求日</th><th>請求書番号</th><th>件名</th><th className="num">請求額</th><th>支払期限</th><th className="num">未入金</th><th>状況</th></tr></thead>
            <tbody>
              {invs.slice(0, 30).map((i) => (
                <tr key={i.id}><td>{i.issueDate}</td><td><Link className="font-bold text-navy-700 hover:underline" href={`/invoices/${i.id}`}>{i.invoiceNumber}</Link></td><td>{i.subject}</td><td className="num">{yen(i.total)}</td><td>{i.dueDate}</td><td className="num">{yen(i.bal.outstanding)}</td><td><InvoiceStatusBadge inv={i} /></td></tr>
              ))}
              {!invs.length && <tr><td colSpan={7} className="text-center text-slate-500">まだありません</td></tr>}
            </tbody>
          </table>
        </TableWrap>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="入金履歴">
          <TableWrap>
            <table className="data">
              <thead><tr><th>入金日</th><th className="num">入金額</th><th>方法</th><th className="num">未充当</th><th>状態</th></tr></thead>
              <tbody>
                {pays.slice(0, 20).map((p) => <tr key={p.id}><td><Link href={`/payments/${p.id}`} className="text-navy-700 hover:underline">{p.paymentDate}</Link></td><td className="num">{yen(p.amount)}</td><td>{PAY_METHOD[p.method]}</td><td className="num">{p.unapplied ? yen(p.unapplied) : "-"}</td><td>{p.status === "ACTIVE" ? "有効" : <Badge>取消</Badge>}</td></tr>)}
                {!pays.length && <tr><td colSpan={5} className="text-center text-slate-500">まだありません</td></tr>}
              </tbody>
            </table>
          </TableWrap>
        </Card>
        <Card title="現場一覧" actions={<LinkButton href={`/sites/new?customer=${c.id}`} size="sm" variant="secondary">＋ 現場を追加</LinkButton>}>
          <ul className="divide-y divide-slate-100 text-sm">
            {c.sites.map((s) => <li key={s.id} className="flex justify-between py-2"><Link href={`/sites/${s.id}`} className="font-bold text-navy-700 hover:underline">{s.name}</Link><Badge>{SITE_STATUS[s.status]}</Badge></li>)}
            {!c.sites.length && <li className="py-2 text-slate-500">まだありません</li>}
          </ul>
        </Card>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="日報（最近の30件）" actions={<LinkButton href={`/worklogs?customer=${c.id}`} size="sm" variant="secondary">すべて見る</LinkButton>}>
          <TableWrap>
            <table className="data">
              <thead><tr><th>作業日</th><th>現場</th><th className="num">人工</th><th className="num">合計</th><th>請求</th></tr></thead>
              <tbody>{logs.slice(0, 30).map((l) => <tr key={l.id}><td><Link href={`/worklogs/${l.id}`} className="text-navy-700 hover:underline">{l.workDate}</Link></td><td>{l.site?.name}</td><td className="num">{formatQuantity(l.manDaysX1000)}</td><td className="num">{yen(l.total)}</td><td>{BILLING_STATUS[l.billingStatus]}</td></tr>)}</tbody>
            </table>
          </TableWrap>
        </Card>
        <Card title="関連PDFファイル">
          <ul className="divide-y divide-slate-100 text-sm">
            {files.map((f) => <li key={f.id} className="py-2"><a href={`/api/files/${f.id}`} target="_blank" className="text-navy-700 hover:underline">{f.fileName}</a></li>)}
            {!files.length && <li className="py-2 text-slate-500">まだありません</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
