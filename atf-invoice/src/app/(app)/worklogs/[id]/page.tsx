import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card, Badge } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { WorkLogForm } from "@/components/worklog-form";
import { workLogFormData, toValues } from "@/lib/services/worklog-form-data";
import { deleteWorkLogAction } from "@/app/actions";
import { BILLING_STATUS } from "@/lib/labels";
import { nowJSTString } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function EditWorkLog({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const w = await prisma.workLog.findUnique({ where: { id }, include: { expenses: true, invoiceLinks: { include: { invoice: true } } } });
  if (!w || w.deletedAt) notFound();
  const d = await workLogFormData();
  if (!d.customers.some((c) => c.id === w.customerId)) {
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: w.customerId } });
    d.customers.push({ id: c.id, name: c.name, defaultUnitPrice: c.defaultUnitPrice, defaultTaxRate: c.defaultTaxRate });
  }
  if (w.siteId && !d.sites.some((s) => s.id === w.siteId)) {
    const s = await prisma.site.findUniqueOrThrow({ where: { id: w.siteId } });
    d.sites.push({ id: s.id, name: s.name, customerId: s.customerId, unitPrice: s.unitPrice });
  }
  const history = await prisma.auditLog.findMany({ where: { entity: "WorkLog", entityId: String(id) }, orderBy: { createdAt: "desc" } });
  return (
    <div className="space-y-4">
      <PageHeader
        title={`日報の確認・修正（${w.workDate}）`}
        description={<Badge tone={w.billingStatus === "BILLED" ? "green" : w.billingStatus === "IN_DRAFT" ? "yellow" : "orange"}>{BILLING_STATUS[w.billingStatus]}</Badge>}
        actions={w.billingStatus === "UNBILLED" && <ConfirmAction action={deleteWorkLogAction} fields={{ id }} label="削除" title="日報の削除" body="削除した日報は一覧に表示されなくなります（履歴は残ります）。" needReason danger />}
      />
      <Card><WorkLogForm mode="edit" id={id} billingStatus={w.billingStatus} {...d} lastLog={null} initial={toValues(w)} /></Card>
      {w.invoiceLinks.length > 0 && (
        <Card title="この日報を含む請求書">
          <ul className="text-sm">{w.invoiceLinks.map((l) => <li key={l.id}><Link href={`/invoices/${l.invoiceId}`} className="text-navy-700 underline">{l.invoice.invoiceNumber ?? `下書き #${l.invoiceId}`}</Link>（{l.invoice.status === "CANCELLED" ? "取消" : l.invoice.status === "DRAFT" ? "下書き" : "発行済み"}）</li>)}</ul>
        </Card>
      )}
      <Card title="修正履歴">
        <ul className="space-y-1 text-sm">{history.map((h) => <li key={h.id}>{nowJSTString(h.createdAt)}　{({ CREATE: "登録", UPDATE: "修正", DELETE: "削除" } as Record<string, string>)[h.action] ?? h.action}{h.reason ? `（理由：${h.reason}）` : ""}</li>)}</ul>
      </Card>
    </div>
  );
}
