// 請求書PDFをZIPで一括ダウンロード（条件：取引先・年月・状況など）
import fs from "node:fs/promises";
import JSZip from "jszip";
import { prisma } from "@/lib/db";
import { monthStart, monthEnd, fiscalYearRange } from "@/lib/dates";
import { getSettings } from "@/lib/services/settings";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const where: Record<string, unknown> = { status: { in: ["ISSUED", "CANCELLED"] } };
  const ym = sp.get("ym");
  if (ym && /^\d{4}-\d{2}$/.test(ym)) { const [y, m] = ym.split("-").map(Number); where.issueDate = { gte: monthStart(y, m), lte: monthEnd(y, m) }; }
  const fy = sp.get("fy");
  if (fy && /^\d{4}$/.test(fy) && !ym) { const r = fiscalYearRange(Number(fy), (await getSettings()).fiscalStartMonth); where.issueDate = { gte: r.start, lte: r.end }; }
  if (Number(sp.get("customer"))) where.customerId = Number(sp.get("customer"));
  const ids = sp.get("ids");
  if (ids) where.id = { in: ids.split(",").map(Number).filter(Boolean) };
  const invs = await prisma.invoice.findMany({ where, include: { files: true } });
  const zip = new JSZip();
  let n = 0;
  for (const inv of invs) {
    for (const f of inv.files.filter((x) => x.kind === "INVOICE_PDF" || x.kind === "IMPORTED_PDF")) {
      const buf = await fs.readFile(f.absPath).catch(() => null);
      if (!buf) continue;
      const [y, m] = inv.issueDate.split("-");
      zip.file(`${y}年/${Number(m)}月/${f.fileName}`, buf);
      n++;
    }
  }
  if (!n) return new Response("PDFがありません", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const out = await zip.generateAsync({ type: "uint8array" });
  return new Response(new Uint8Array(out), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`請求書PDF_${ym ?? "一括"}.zip`)}` } });
}
