// 請求書総括表（取引先・対象月の確定済み請求書を現場ごとに一覧）。ブラウザの印刷でPDFにできます。
import { requireUser } from "@/lib/server/session";
import { asUser } from "@/lib/server/db";
import { fontCss } from "@/lib/server/services/pdf";
import { renderSummaryHtml } from "@/lib/invoice-html";
import { calcDueDate, monthEnd, parts } from "@/lib/calc/dates";

export async function GET(req: Request) {
  const u = await requireUser();
  const sp = new URL(req.url).searchParams;
  const client = sp.get("client") ?? "";
  const month = /^\d{4}-\d{2}$/.test(sp.get("month") ?? "") ? sp.get("month")! : "";
  if (!client || !month) return new Response("取引先と月を指定してください", { status: 400 });
  const html = await asUser(u.id, async (tx) => {
    const [c] = await tx`select * from clients where id = ${client}`;
    const [co] = await tx`select * from company_settings where id = 1`;
    const rows = await tx`select coalesce(p.business_no || ' ', '') || coalesce(p.name, '調整') as label, coalesce(t.name, '') || case when p.manager <> '' then '・' || p.manager else '' end as trade,
        sum(ii.amount)::bigint as amount, max(i.breakdown::text) as bd, i.id as inv
      from invoices i join invoice_items ii on ii.invoice_id = i.id left join projects p on p.id = ii.project_id left join trades t on t.id = p.trade_id
      where i.client_id = ${client} and i.billing_month = ${`${month}-01`} and i.status = 'issued' group by 1, 2, i.id order by 1`;
    const [y, m] = parts(`${month}-01`);
    const closing = c.closing_day >= 31 ? monthEnd(y, m) : `${month}-${String(c.closing_day).padStart(2, "0")}`;
    const data = rows.map((r) => { const amount = Number(r.amount); const tax = Math.round((amount * 10) / 100); return { label: r.label, trade: r.trade, amount, tax, total: amount + tax }; });
    void calcDueDate;
    return renderSummaryHtml({ clientName: c.name, closingDate: closing, bank: `${co.bank_name}　${co.bank_branch}　${co.bank_account_type}　${co.bank_account_number}`, bankHolder: co.bank_account_holder, rows: data }, fontCss("/api/fonts"));
  });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
