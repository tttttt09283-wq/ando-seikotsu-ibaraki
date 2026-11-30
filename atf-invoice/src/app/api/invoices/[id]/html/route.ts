// 保存済み請求書の印刷用HTML（ブラウザで印刷・プレビュー）
import { buildView } from "@/lib/services/invoices";
import { renderInvoiceHtml } from "@/lib/invoice-html";
import { fontCss } from "@/lib/services/pdf";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const view = await buildView(Number((await params).id));
    let html = renderInvoiceHtml(view, fontCss("/api/fonts"));
    if (new URL(req.url).searchParams.get("print") === "1") html = html.replace("</body>", `<script>document.fonts.ready.then(()=>setTimeout(()=>print(),300))</script></body>`);
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    return new Response(String((e as Error).message), { status: 404 });
  }
}
