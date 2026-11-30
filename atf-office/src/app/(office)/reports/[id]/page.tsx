import { notFound } from "next/navigation";
import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Alert } from "@/components/ui";
import { ReportForm } from "@/components/report-form";
import { options } from "@/lib/server/options";
import { dt } from "@/lib/format";

export const dynamic = "force-dynamic";
const ACT: Record<string, string> = { SHEET_CREATE: "現場シートから取得", SHEET_UPDATE: "現場シートで修正", EDIT: "本部で修正", CREATE: "本部で登録", APPROVE: "承認", RETURN: "差し戻し", CONFLICT_ACCEPT: "現場の変更を採用", CONFLICT_REJECT: "本部の内容を維持" };

export default async function ReportDetail({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const d = await withUser(async (tx, u) => {
    const [r] = await tx`select id, work_date::text, employee_id, project_id, coalesce(trade_id::text,'') as trade_id, trim(trailing '.' from trim(trailing '0' from man_days::text)) as man_days, trim(trailing '.' from trim(trailing '0' from overtime_hours::text)) as overtime_hours, description, notes, status, source, sheet_record_id from daily_reports where id = ${id}`;
    const hist = u.role === "admin" ? await tx`select * from audit_logs where entity in ('daily_report','report') and entity_id = ${id} order by created_at desc` : [];
    const billed = await tx`select 1 from invoice_source_links where billed_daily_report_id = ${id}`;
    return { r, hist, billed: billed.length > 0, o: await options(tx) };
  });
  if (!d.r) notFound();
  return (
    <div className="space-y-4">
      <PageHeader title={`日報の確認・修正（${d.r.work_date}）`} />
      {d.billed && <Alert tone="orange">請求済みの日報です。修正するには先に請求書を取り消してください。</Alert>}
      {d.r.source === "sheet" && <Alert>現場シートから取り込んだ日報です。本部で修正すると、現場シートの同じ行（レコードID {d.r.sheet_record_id}）にも反映します。現場側でも同時に変更されていた場合は上書きせず、「確認が必要な変更」でどちらにするか選びます。</Alert>}
      <Card><ReportForm r={d.r as never} employees={d.o.employees} projects={d.o.projects} trades={d.o.trades} /></Card>
      {d.hist.length > 0 && <Card title="修正履歴"><ul className="space-y-1 text-sm">{d.hist.map((h) => <li key={h.id}><b>{dt(h.created_at)}</b>　{ACT[h.action] ?? h.action}{h.reason ? `（${h.reason}）` : ""}</li>)}</ul></Card>}
    </div>
  );
}
