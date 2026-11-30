import { Badge } from "./ui";
import { statusTone, type InvoiceBalance } from "@/lib/payment-status";

export function InvoiceStatusBadge({ inv }: { inv: { status: string; bal: InvoiceBalance } }) {
  const t = statusTone(inv.bal, inv.status);
  return <Badge tone={t.tone}>{t.label}</Badge>;
}
