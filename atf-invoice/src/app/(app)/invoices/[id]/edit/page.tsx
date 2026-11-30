import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Alert } from "@/components/ui";
import { InvoiceEditor } from "@/components/invoice-editor";
import { editorData } from "@/lib/services/editor-data";
import { qtyString, type Rounding } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function EditInvoice({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const inv = await prisma.invoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, workLogLinks: true } });
  if (!inv) notFound();
  if (inv.status === "CANCELLED" || inv.status === "ISSUING") redirect(`/invoices/${id}`);
  const mode = inv.status === "DRAFT" ? "draft" : "revise";
  const { s, customers, banks, itemMasters, noteTemplates } = await editorData(inv.customerId);
  return (
    <div>
      <PageHeader title={mode === "draft" ? "請求書の編集（下書き）" : `請求書の修正・再発行：${inv.invoiceNumber}`} />
      {mode === "revise" && <Alert tone="orange" className="mb-3">発行済みの請求書は上書きしません。修正すると「第{inv.version + 1}版」として新しいPDFを作り、今の版のPDFと内容は履歴として残ります。日報との紐付けは変わりません。</Alert>}
      {inv.workLogLinks.length > 0 && mode === "draft" && <Alert className="mb-3">この下書きは日報 {inv.workLogLinks.length}件から作成されています。明細を編集しても日報の紐付けはそのままです。</Alert>}
      <InvoiceEditor
        mode={mode}
        id={id}
        invoiceNumber={inv.invoiceNumber}
        version={inv.version}
        customers={customers}
        banks={banks}
        itemMasters={itemMasters}
        noteTemplates={noteTemplates}
        rounding={inv.taxRounding as Rounding}
        defaultUnitPrice={s.defaultUnitPrice}
        initial={{
          customerId: inv.customerId,
          billToName: inv.billToName,
          honorific: inv.honorific as "御中",
          contactName: inv.contactName,
          issueDate: inv.issueDate,
          subject: inv.subject,
          periodStart: inv.periodStart ?? "",
          periodEnd: inv.periodEnd ?? "",
          dueDate: inv.dueDate ?? "",
          paymentMethodText: inv.paymentMethodText,
          issuerName: inv.issuerName,
          bankAccountId: inv.bankAccountId,
          notes: inv.notes,
          priceMode: inv.priceMode as "EXCLUSIVE",
          items: inv.items.map((i) => ({ siteName: i.siteName, workDateText: i.workDateText, description: i.description, quantity: qtyString(i.quantityX1000), unit: i.unit, unitPrice: i.unitPrice, taxCategory: i.taxCategory as "T10", isDiscount: i.isDiscount })),
          workLogIds: inv.workLogLinks.map((l) => l.workLogId),
        }}
      />
    </div>
  );
}
