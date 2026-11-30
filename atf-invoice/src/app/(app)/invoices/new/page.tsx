import { PageHeader, Empty, LinkButton } from "@/components/ui";
import { InvoiceEditor } from "@/components/invoice-editor";
import { editorData } from "@/lib/services/editor-data";
import { calcDueDate, todayJST } from "@/lib/dates";
import type { Rounding } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const sp = await searchParams;
  const { s, customers, banks, itemMasters, noteTemplates } = await editorData();
  if (!customers.length) return <div><PageHeader title="請求書作成" /><Empty title="取引先が登録されていません"><LinkButton href="/customers/new">取引先を追加する</LinkButton></Empty></div>;
  const today = todayJST();
  const c = customers.find((x) => x.id === Number(sp.customer));
  return (
    <div>
      <PageHeader
        title="請求書作成"
        description="手動で作成します。日報から作る場合や過去の請求書を複製する場合は右のボタンから。"
        actions={<><LinkButton href="/invoices/bulk" variant="secondary">月末一括作成（日報から）</LinkButton><LinkButton href="/invoices/from-worklogs" variant="secondary">日報から作成</LinkButton><LinkButton href="/invoices?status=ISSUED" variant="secondary">過去の請求書を複製</LinkButton><LinkButton href="/invoices/import" variant="ghost">既存PDFの登録</LinkButton></>}
      />
      <InvoiceEditor
        mode="new"
        customers={customers}
        banks={banks}
        itemMasters={itemMasters}
        noteTemplates={noteTemplates}
        rounding={s.taxRounding as Rounding}
        defaultUnitPrice={s.defaultUnitPrice}
        initial={{
          customerId: c?.id ?? (0 as never),
          billToName: c?.name ?? "",
          honorific: (c?.honorific ?? "御中") as "御中",
          contactName: c?.contactName ?? "",
          issueDate: today,
          subject: "",
          periodStart: "",
          periodEnd: "",
          dueDate: c ? calcDueDate(today, c) : "",
          paymentMethodText: s.defaultPaymentText,
          issuerName: s.issuerName,
          bankAccountId: banks.find((b) => b.isDefault)?.id ?? banks[0]?.id ?? null,
          notes: s.defaultNotes,
          priceMode: "EXCLUSIVE",
          items: [{ siteName: "", workDateText: "", description: "作業費", quantity: "1", unit: "人工", unitPrice: c?.defaultUnitPrice ?? s.defaultUnitPrice, taxCategory: "T10", isDiscount: false }],
          workLogIds: [],
        }}
      />
    </div>
  );
}
