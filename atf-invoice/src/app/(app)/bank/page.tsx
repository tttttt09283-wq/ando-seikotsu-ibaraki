import Link from "next/link";
import { prisma } from "@/lib/db";
import { PageHeader, Card, TableWrap, Badge, LinkButton, Empty, Alert } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { BankImport } from "@/components/bank-import";
import { candidatesFor } from "@/lib/services/bank";
import { MATCH_LABEL } from "@/lib/bank-csv";
import { yen } from "@/lib/money";
import { nowJSTString } from "@/lib/dates";
import { ignoreBankTxAction, cancelPaymentAction } from "@/app/actions";

export const dynamic = "force-dynamic";
const ST: Record<string, { label: string; tone: "orange" | "yellow" | "green" | "gray" }> = { UNMATCHED: { label: "未照合", tone: "orange" }, PARTIAL: { label: "一部照合", tone: "yellow" }, MATCHED: { label: "照合済み", tone: "green" }, IGNORED: { label: "対象外", tone: "gray" } };

export default async function BankPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const templates = await prisma.bankCsvTemplate.findMany({ orderBy: { name: "asc" } });
  const open = await prisma.bankTransaction.findMany({ where: { status: { in: ["UNMATCHED", "PARTIAL"] }, deposit: { gt: 0 } }, orderBy: { txDate: "asc" }, select: { id: true } });
  const cands = await candidatesFor(open.map((o) => o.id));
  const done = await prisma.bankTransaction.findMany({
    where: sp.show === "all" ? {} : { status: { in: ["MATCHED", "IGNORED"] } },
    include: { payments: { include: { allocations: { where: { status: "ACTIVE" }, include: { invoice: { select: { id: true, invoiceNumber: true } } } } } } },
    orderBy: { txDate: "desc" },
    take: 100,
  });
  const batches = await prisma.bankImportBatch.findMany({ orderBy: { id: "desc" }, take: 20 });
  return (
    <div className="space-y-4">
      <PageHeader title="銀行明細の取込・照合" description="銀行のサイトからダウンロードした入出金明細CSVを取り込み、請求書と照合します。銀行のID・パスワードは使いません。" />
      <Card title="CSVの取込"><BankImport templates={templates} /></Card>
      <Card title={`照合が必要な入金明細（${cands.length}件）`}>
        <Alert className="mb-3">候補を表示するだけで、自動では入金済みにしません。「この候補で入金確認」を押すと確認画面が開き、金額・充当先・振込手数料の扱いを確認してから登録します。</Alert>
        {!cands.length ? <Empty title="照合待ちの入金明細はありません" /> : (
          <div className="space-y-3">
            {cands.map((c) => (
              <div key={c.tx.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">{c.tx.txDate}</span>　{c.tx.payerName}　<span className="text-sm text-slate-500">{c.tx.description}</span>
                    <div className="text-lg font-bold tabular text-navy-700">{yen(c.tx.deposit)}{c.remaining !== c.tx.deposit && <span className="ml-2 text-sm text-orange-700">（未充当 {yen(c.remaining)}）</span>}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={c.kind === "NONE" ? "red" : c.kind === "EXACT" ? "green" : "orange"}>{MATCH_LABEL[c.kind]}</Badge>
                    <LinkButton href={`/payments/new?bankTx=${c.tx.id}`} size="sm" variant="secondary">請求書を自分で選ぶ</LinkButton>
                    <ConfirmAction action={ignoreBankTxAction} fields={{ id: c.tx.id, ignored: "1" }} label="対象外にする" title="照合の対象外にする" body="売上の入金ではない明細（利息・振替など）は対象外にできます。あとで戻せます。" />
                  </div>
                </div>
                {c.candidates.length > 0 && (
                  <ul className="mt-2 divide-y divide-slate-100 text-sm">
                    {c.candidates.map((k, i) => (
                      <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span><Badge tone={k.kind === "EXACT" ? "green" : k.kind === "AMOUNT_DIFF" ? "red" : "yellow"}>{MATCH_LABEL[k.kind]}</Badge>　{k.invoiceIds.map((id) => { const inv = c.invoices.find((x) => x.id === id)!; return `${inv.customerName} ${inv.invoiceNumber}（未入金 ${yen(inv.outstanding)}）`; }).join(" ＋ ")}　<span className="text-slate-500">{k.reason}</span></span>
                        <LinkButton href={`/payments/new?bankTx=${c.tx.id}&invoices=${k.invoiceIds.join(",")}`} size="sm" variant="success">この候補で入金確認</LinkButton>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="照合済み・対象外の明細" actions={<LinkButton href={sp.show === "all" ? "/bank" : "/bank?show=all"} size="sm" variant="ghost">{sp.show === "all" ? "照合済みだけ表示" : "すべて表示"}</LinkButton>}>
        <TableWrap>
          <table className="data">
            <thead><tr><th>取引日</th><th>振込人名・摘要</th><th className="num">入金</th><th className="num">出金</th><th>状況</th><th>充当先</th><th>操作</th></tr></thead>
            <tbody>
              {done.map((t) => (
                <tr key={t.id}>
                  <td>{t.txDate}</td><td>{t.payerName} <span className="text-xs text-slate-500">{t.description}</span></td><td className="num">{t.deposit ? yen(t.deposit) : ""}</td><td className="num">{t.withdrawal ? yen(t.withdrawal) : ""}</td>
                  <td><Badge tone={ST[t.status].tone}>{ST[t.status].label}</Badge></td>
                  <td className="text-sm">{t.payments.filter((p) => p.status === "ACTIVE").flatMap((p) => p.allocations.map((a) => <Link key={a.id} href={`/invoices/${a.invoice.id}`} className="mr-2 underline">{a.invoice.invoiceNumber}（{yen(a.amount)}）</Link>))}</td>
                  <td className="whitespace-nowrap">
                    {t.status === "IGNORED" && t.deposit > 0 && <ConfirmAction action={ignoreBankTxAction} fields={{ id: t.id, ignored: "0" }} label="照合対象に戻す" title="照合対象に戻す" />}
                    {t.payments.filter((p) => p.status === "ACTIVE").map((p) => <ConfirmAction key={p.id} action={cancelPaymentAction} fields={{ id: p.id }} label="照合を取消" title="照合の取消" body="この明細から登録した入金を取り消します。請求書の未入金残高が元に戻り、明細は未照合に戻ります（履歴は残ります）。再照合できます。" needReason danger />)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Card>
      <Card title="取込履歴">
        <ul className="text-sm">{batches.map((b) => <li key={b.id}>{nowJSTString(b.createdAt)}　{b.fileName}　{b.importedCount}件登録／{b.rowCount}行（{b.encoding}）{b.originalFileId && <a href={`/api/files/${b.originalFileId}?download=1`} className="ml-2 text-navy-700 underline">CSV原本</a>}</li>)}{!batches.length && <li className="text-slate-500">まだありません</li>}</ul>
      </Card>
    </div>
  );
}
