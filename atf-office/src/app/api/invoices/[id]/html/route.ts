import { requireUser } from "@/lib/server/session";
import { asUser } from "@/lib/server/db";
import { invoiceDoc, fontCss } from "@/lib/server/services/pdf";
import { renderInvoiceHtml } from "@/lib/invoice-html";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const id = (await params).id;
  const ok = await asUser(u.id, (tx) => tx`select 1 from invoices where id = ${id}`); // RLS で閲覧できるか確認
  if (!ok.length) return new Response("見つかりません", { status: 404 });
  return new Response(renderInvoiceHtml(await invoiceDoc(id), fontCss("/api/fonts")), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
