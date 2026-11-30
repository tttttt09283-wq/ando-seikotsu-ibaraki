// Playwright（Chromium）による PDF 生成。日本語フォントは同梱の Noto Sans JP を使い、読み込み完了後に生成する。
import fs from "node:fs";
import path from "node:path";

const FONT_HOST = "https://atf-fonts.local";
const fontDir = () => path.join(process.cwd(), "node_modules", "@fontsource", "noto-sans-jp");

let cssCache: Record<string, string> = {};

/** フォントCSS（baseUrl に woff2 の置き場所を指定） */
export function fontCss(baseUrl: string): string {
  if (cssCache[baseUrl]) return cssCache[baseUrl];
  let css = "";
  for (const w of ["400", "700"]) {
    const raw = fs.readFileSync(path.join(fontDir(), `${w}.css`), "utf8");
    css += raw
      .replace(/url\(\.\/files\/([^)]+?\.woff2)\) format\('woff2'\), url\(\.\/files\/[^)]+?\.woff\) format\('woff'\)/g, `url(${baseUrl}/$1) format('woff2')`)
      .replace(/font-display: swap/g, "font-display: block");
  }
  cssCache[baseUrl] = css;
  return css;
}

/** フォントファイル名の検証付き読み込み（パストラバーサル防止） */
export function readFontFile(name: string): Buffer | null {
  if (!/^noto-sans-jp-[\w-]+\.woff2$/.test(name)) return null;
  const p = path.join(fontDir(), "files", name);
  try {
    return fs.readFileSync(p);
  } catch {
    return null;
  }
}

export const pdfFontCss = () => fontCss(FONT_HOST);

type Browser = import("playwright").Browser;
let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b && b.isConnected()) return b;
  }
  const { chromium } = await import("playwright");
  browserPromise = chromium.launch({ headless: true }).catch((e: Error) => {
    browserPromise = null;
    throw new Error(
      "PDF作成用のブラウザ（Chromium）を起動できませんでした。初回セットアップ（初回セットアップ.command）を実行してください。詳細：" + e.message.split("\n")[0],
    );
  });
  return browserPromise;
}

export interface PdfOptions {
  landscape?: boolean;
  /** ページ番号を下部に入れる */
  pageNumbers?: boolean;
  footerLabel?: string;
}

/** HTML から PDF を作る。フォント読み込み完了を待ってから出力する。 */
export async function htmlToPdf(html: string, opts: PdfOptions = {}): Promise<Buffer> {
  const browser = await getBrowser();
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    // 外部への通信はすべて止め、フォントだけを手元のファイルから返す（請求書の内容を外部へ送らない）
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (url.startsWith(FONT_HOST + "/")) {
        const buf = readFontFile(url.slice(FONT_HOST.length + 1));
        if (buf) return route.fulfill({ status: 200, body: buf, contentType: "font/woff2" });
        return route.fulfill({ status: 404, body: "" });
      }
      if (url.startsWith("data:") || url === "about:blank") return route.continue();
      return route.abort();
    });
    await page.setContent(html, { waitUntil: "load" });
    // 使われている文字のフォントを明示的に読み込み、完了を待つ
    await page.evaluate(async () => {
      const text = document.body.innerText;
      await Promise.all([
        document.fonts.load(`400 12px "Noto Sans JP"`, text),
        document.fonts.load(`700 12px "Noto Sans JP"`, text),
      ]);
      await document.fonts.ready;
    });
    const ok = await page.evaluate(() => document.fonts.check(`12px "Noto Sans JP"`, "請求書"));
    if (!ok) throw new Error("日本語フォントの読み込みに失敗しました");
    const footer = `<div style="width:100%;font-size:8px;color:#64748b;text-align:center;font-family:sans-serif;">${
      opts.footerLabel ? opts.footerLabel.replace(/[<>&]/g, "") + "　" : ""
    }<span class="pageNumber"></span> / <span class="totalPages"></span></div>`;
    const pdf = await page.pdf({
      format: "A4",
      landscape: !!opts.landscape,
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: opts.pageNumbers !== false,
      headerTemplate: "<div></div>",
      footerTemplate: footer,
    });
    return Buffer.from(pdf);
  } finally {
    await ctx.close();
  }
}

export async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    await b?.close().catch(() => {});
  }
}
