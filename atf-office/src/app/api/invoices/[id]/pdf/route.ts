import { requireUser } from "@/lib/server/session";
import { asUser } from "@/lib/server/db";
import { readStoredFile } from "@/lib/server/services/pdf";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const id = (await params).id;
  const [inv] = await asUser(u.id, (tx) => tx`select number, pdf_path from invoices where id = ${id}`);
  if (!inv?.pdf_path) return new Response("PDFがありません", { status: 404 });
  const buf = await readStoredFile(inv.pdf_path);
  return new Response(new Uint8Array(buf), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(`請求書_${inv.number}.pdf`)}`, "cache-control": "no-store" } });
}
