// PDF の作成と保存（非公開）。開発：data/storage、本番：Supabase Storage の非公開バケット。
import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { sql, UserError } from "../db";
import { renderInvoiceHtml, type InvoiceDoc } from "@/lib/invoice-html";

const FONT_HOST = "https://atf-fonts.local";
const fontDir = () => path.join(process.cwd(), "node_modules", "@fontsource", "noto-sans-jp");
export function fontCss(base: string) {
  let css = "";
  for (const w of ["400", "700"]) {
    css += fs.readFileSync(path.join(fontDir(), `${w}.css`), "utf8")
      .replace(/url\(\.\/files\/([^)]+?\.woff2)\) format\('woff2'\), url\(\.\/files\/[^)]+?\.woff\) format\('woff'\)/g, `url(${base}/$1) format('woff2')`)
      .replace(/font-display: swap/g, "font-display: block");
  }
  return css;
}
export function readFont(name: string) {
  if (!/^noto-sans-jp-[\w-]+\.woff2$/.test(name)) return null;
  try { return fs.readFileSync(path.join(fontDir(), "files", name)); } catch { return null; }
}

/** PDF作成用のブラウザ。サーバーレス（Vercel 等）では @sparticuz/chromium、それ以外は Playwright の Chromium を使う */
async function launchBrowser() {
  const { chromium } = await import("playwright-core");
  if (process.env.VERCEL || process.env.PDF_CHROMIUM === "sparticuz") {
    const sparticuz = (await import("@sparticuz/chromium")).default;
    return chromium.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args, headless: true });
  }
  const pw = await import("playwright");
  return pw.chromium.launch();
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const u = route.request().url();
      if (u.startsWith(FONT_HOST)) { const b = readFont(u.slice(FONT_HOST.length + 1)); return b ? route.fulfill({ body: b, contentType: "font/woff2" }) : route.fulfill({ status: 404 }); }
      if (u.startsWith("data:") || u === "about:blank") return route.continue();
      return route.abort(); // 外部への通信は止める
    });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => { const t = document.body.innerText; await Promise.all([document.fonts.load('400 12px "Noto Sans JP"', t), document.fonts.load('700 12px "Noto Sans JP"', t)]); await document.fonts.ready; });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  } finally {
    await browser.close();
  }
}

export async function invoiceDoc(invoiceId: string): Promise<InvoiceDoc> {
  const db = sql();
  const [inv] = await db`select i.*, i.issue_date::text as issue, i.due_date::text as due, c.name as client_name, c.honorific from invoices i join clients c on c.id = i.client_id where i.id = ${invoiceId}`;
  if (!inv) throw new UserError("請求書が見つかりません");
  const co = inv.snapshot?.company ?? (await db`select * from company_settings where id = 1`)[0];
  const items = inv.snapshot?.items ?? (await db`select * from invoice_items where invoice_id = ${invoiceId} order by sort`);
  return {
    number: inv.number ?? "（確定時に採番）",
    issueDate: inv.issue,
    dueDate: inv.due,
    subject: inv.subject,
    clientName: inv.snapshot?.client?.name ?? inv.client_name,
    honorific: inv.honorific,
    issuer: co.issuer_name,
    company: { name: co.trade_name || co.company_name, postal: co.postal_code, address: co.address, phone: co.phone, regNo: co.invoice_reg_no, bank: `金融機関名：${co.bank_name}　支店名：${co.bank_branch}　口座種別：${co.bank_account_type}　口座番号：${co.bank_account_number}`, bankHolder: co.bank_account_holder },
    items: items.map((i: Record<string, unknown>) => ({ description: String(i.description), quantity: String(i.quantity).replace(/\.?0+$/, ""), unit: String(i.unit), unitPrice: Number(i.unit_price), amount: Number(i.amount) })),
    subtotal: Number(inv.subtotal),
    breakdown: (inv.breakdown ?? []).map((b: { rate: number; base: number; tax: number }) => ({ rate: b.rate, base: b.base, tax: b.tax })),
    total: Number(inv.total),
    notes: inv.notes,
    paymentMethod: "口座振り込み",
    draft: inv.status !== "issued",
  };
}

async function saveFile(rel: string, buf: Buffer, mime: string): Promise<string> {
  if (process.env.PDF_STORAGE === "supabase") {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { error } = await sb.storage.from(process.env.SUPABASE_STORAGE_BUCKET || "atf-private").upload(rel, buf, { contentType: mime, upsert: false });
    if (error) throw new Error(`保存に失敗しました：${error.message}`);
    return `supabase://${rel}`;
  }
  const p = path.join(process.cwd(), "data", "storage", rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, buf, { flag: "wx" }); // 上書きしない
  return `local://${rel}`;
}
export async function readStoredFile(ref: string): Promise<Buffer> {
  if (ref.startsWith("supabase://")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await sb.storage.from(process.env.SUPABASE_STORAGE_BUCKET || "atf-private").download(ref.slice(11));
    if (error || !data) throw new Error("ファイルを読み込めませんでした");
    return Buffer.from(await data.arrayBuffer());
  }
  const base = path.join(process.cwd(), "data", "storage");
  const p = path.resolve(base, ref.replace(/^local:\/\//, ""));
  if (!p.startsWith(base + path.sep)) throw new Error("不正なパスです");
  return fs.readFileSync(p);
}

/** 確定済み請求書のPDFを作って保存（年/月/取引先 で整理） */
export async function generateInvoicePdf(invoiceId: string): Promise<string> {
  const doc = await invoiceDoc(invoiceId);
  if (doc.draft) throw new UserError("確定済みの請求書だけPDFを保存できます");
  const pdf = await htmlToPdf(renderInvoiceHtml(doc, fontCss(FONT_HOST)));
  const [y, m] = doc.issueDate.split("-");
  const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]/g, "_");
  const rel = `invoices/${y}年/${Number(m)}月/${safe(doc.clientName)}/${doc.issueDate.replace(/-/g, "")}_${safe(doc.clientName)}_${safe(doc.number)}_${Date.now()}.pdf`;
  const ref = await saveFile(rel, pdf, "application/pdf");
  const sha = crypto.createHash("sha256").update(pdf).digest("hex");
  await sql()`update invoices set pdf_path = ${ref}, pdf_sha256 = ${sha} where id = ${invoiceId}`;
  await sql()`insert into attachments (entity, entity_id, storage_path, file_name, mime, size, sha256) values ('invoice', ${invoiceId}, ${ref}, ${path.basename(rel)}, 'application/pdf', ${pdf.length}, ${sha})`;
  return rel;
}
