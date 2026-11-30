// 入力中の請求書のプレビューHTML（保存しない）
import { previewView } from "@/lib/services/invoices";
import { renderInvoiceHtml } from "@/lib/invoice-html";
import { fontCss } from "@/lib/services/pdf";

export async function POST(req: Request) {
  try {
    const input = await req.json();
    const view = await previewView(input);
    return new Response(renderInvoiceHtml(view, fontCss("/api/fonts")), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    const msg = String((e as Error).message).replace(/[<>&]/g, "");
    return new Response(`<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;color:#b91c1c;padding:16px">プレビューできません：${msg}</body>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
}
