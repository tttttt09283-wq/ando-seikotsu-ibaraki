import { listInvoices, ISSUED_WHERE } from "./queries";
import type { PayInvoice } from "@/components/payment-form";

export async function payableInvoices(): Promise<PayInvoice[]> {
  const rows = (await listInvoices({ ...ISSUED_WHERE, status: "ISSUED" }, undefined)).filter((r) => r.bal.outstanding > 0);
  const { prisma } = await import("../db");
  const cust = new Map((await prisma.customer.findMany({ select: { id: true, transferFeeBearer: true } })).map((c) => [c.id, c.transferFeeBearer]));
  return rows
    .sort((a, b) => (a.dueDate ?? a.issueDate).localeCompare(b.dueDate ?? b.issueDate))
    .map((r) => ({ id: r.id, invoiceNumber: r.invoiceNumber, customerId: r.customerId, customerName: r.customer.name, total: r.total, paid: r.bal.paid, outstanding: r.bal.outstanding, dueDate: r.dueDate, issueDate: r.issueDate, feeBearer: cust.get(r.customerId) ?? "CUSTOMER" }));
}
