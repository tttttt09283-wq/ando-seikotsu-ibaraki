import { withUser } from "@/lib/server/session";
import { PageHeader, Card } from "@/components/ui";
import { InvoiceNew } from "@/components/invoice-new";
import { pickMonth } from "@/lib/server/month";
import { addMonths, parts } from "@/lib/calc/dates";

export const dynamic = "force-dynamic";

export default async function NewInvoice() {
  const [y, m] = parts(pickMonth().start);
  const [py, pm] = addMonths(y, m, -1);
  const d = await withUser(async (tx) => ({
    clients: (await tx`select id, name from clients where status = 'active' order by kana, name`) as unknown as { id: string; name: string }[],
    projects: (await tx`select p.id, p.sheet_label as name, p.client_id, p.contract_type,
      case when p.contract_type = 'manday' then (select count(*) from daily_reports d where d.project_id = p.id and d.status = 'approved' and not exists (select 1 from invoice_source_links l where l.billed_daily_report_id = d.id))::text || '件の未請求日報'
           else (select count(*) from revenue_entries r where r.project_id = p.id and r.invoice_id is null)::text || '件の未請求計上' end as billable
      from projects p order by p.sheet_label`) as unknown as { id: string; name: string; client_id: string; contract_type: string; billable: string }[],
  }));
  return <div className="space-y-4"><PageHeader title="請求書を作る" description="取引先・対象月・現場を選ぶと、明細を自動で作ります。金額を確認・調整してから確定します。" /><Card><InvoiceNew clients={d.clients} projects={d.projects} month={`${py}-${String(pm).padStart(2, "0")}`} /></Card></div>;
}
