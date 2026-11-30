import { PageHeader, Card, Empty } from "@/components/ui";
import { PaymentForm } from "@/components/payment-form";
import { payableInvoices } from "@/lib/services/pay-data";
import { prisma } from "@/lib/db";
import { todayJST } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ invoice?: string; invoices?: string; bankTx?: string }> }) {
  const sp = await searchParams;
  const invoices = await payableInvoices();
  const pre = (sp.invoices ?? sp.invoice ?? "").split(",").map(Number).filter((id) => invoices.some((i) => i.id === id));
  let bankTx = null;
  if (Number(sp.bankTx)) {
    const t = await prisma.bankTransaction.findUnique({ where: { id: Number(sp.bankTx) }, include: { payments: { where: { status: "ACTIVE" } } } });
    if (t) bankTx = { id: t.id, txDate: t.txDate, remaining: t.deposit - t.payments.reduce((s, p) => s + p.amount, 0), payerName: t.payerName, description: t.description };
  }
  return (
    <div>
      <PageHeader title="入金の確認・登録" description="内容を確認して「確認して入金を登録する」を押すと正式に登録されます。入金日・金額は変更できます。" />
      <Card>
        {invoices.length === 0 && !bankTx ? <Empty title="未入金の請求書はありません" /> : <PaymentForm invoices={invoices} preselected={pre} today={todayJST()} bankTx={bankTx} returnTo={bankTx ? "/bank" : "/payments"} />}
      </Card>
    </div>
  );
}
