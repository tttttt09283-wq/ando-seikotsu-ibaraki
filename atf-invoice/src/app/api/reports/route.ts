// 帳票の出力（CSV / PDF）。save=1 のときは保存先フォルダにも保存する。
import { buildReport } from "@/lib/services/reports";
import { toCsv } from "@/lib/csv-export";
import { renderTableReportHtml } from "@/lib/invoice-html";
import { htmlToPdf, pdfFontCss } from "@/lib/services/pdf";
import { writeNoOverwrite, recordFile } from "@/lib/services/files";
import { rootDir } from "@/lib/services/settings";
import { sanitizeName } from "@/lib/paths";
import { todayJST, isValidDate, nowJSTString } from "@/lib/dates";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type") ?? "";
  const start = sp.get("start") ?? "";
  const end = sp.get("end") ?? "";
  if (!isValidDate(start) || !isValidDate(end) || start > end) return new Response("期間を正しく指定してください", { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  try {
    const r = await buildReport(type, { start, end, customerId: Number(sp.get("customer")) || undefined, siteId: Number(sp.get("site")) || undefined });
    const format = sp.get("format") === "pdf" ? "pdf" : "csv";
    let body: Buffer;
    if (format === "csv") body = Buffer.from(toCsv(r.header, r.rows), "utf8");
    else body = await htmlToPdf(renderTableReportHtml(r.title, `出力日時：${nowJSTString()}`, r.header, r.rows, pdfFontCss(), r.numericCols), { landscape: true, footerLabel: r.title });
    const fileName = `${todayJST().replace(/-/g, "")}_${sanitizeName(r.title).replace(/\s+/g, "_")}.${format}`;
    let savedTo = "";
    if (sp.get("save") === "1") {
      const [y] = start.split("-");
      savedTo = await writeNoOverwrite(await rootDir(), [r.folder, `${y}年`], fileName, body);
      await recordFile({ kind: "REPORT", absPath: savedTo, buf: body, mime: format === "csv" ? "text/csv" : "application/pdf", docDate: start });
    }
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/pdf",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        ...(savedTo ? { "x-atf-saved": encodeURIComponent(savedTo) } : {}),
      },
    });
  } catch (e) {
    return new Response(`帳票を出力できませんでした：${(e as Error).message}`, { status: 500, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
}
