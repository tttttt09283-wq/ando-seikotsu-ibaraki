// 請求書の印刷用HTML（PDF生成とプレビューで同じHTMLを使う）
import { formatQuantity, taxLabel, yen } from "./money";
import { warekiDate } from "./dates";

export interface InvoiceView {
  invoiceNumber: string | null;
  version: number;
  status: string;
  issueDate: string;
  dueDate: string | null;
  subject: string;
  periodStart: string | null;
  periodEnd: string | null;
  paymentMethodText: string;
  notes: string;
  billTo: { name: string; honorific: string; contactName: string; postalCode: string; address: string };
  company: {
    companyName: string;
    tradeName: string;
    representative: string;
    issuerName: string;
    postalCode: string;
    address: string;
    phone: string;
    fax: string;
    email: string;
    invoiceRegNo: string;
  };
  bank: { bankName: string; branchName: string; branchCode: string; accountType: string; accountNumber: string; accountHolder: string } | null;
  sealDataUri: string | null;
  logoDataUri: string | null;
  items: {
    siteName: string;
    workDateText: string;
    description: string;
    quantityX1000: number;
    unit: string;
    unitPrice: number;
    taxCategory: string;
    amount: number;
    isDiscount: boolean;
  }[];
  totals: {
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    total: number;
    breakdown: { taxCategory: string; rate: number; base: number; tax: number; gross: number }[];
  };
  priceMode: string;
}

export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
const nl2br = (s: string) => esc(s).replace(/\r?\n/g, "<br>");

export const INVOICE_CSS = `
  @page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Noto Sans JP', 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Yu Gothic', 'Meiryo', sans-serif;
         color: #1f2937; font-size: 9.5pt; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff; }
  .navy { color: #1e3a5f; }
  .title { text-align: center; font-size: 22pt; font-weight: 700; letter-spacing: 0.6em; color: #1e3a5f;
           border-bottom: 3px solid #1e3a5f; padding-bottom: 4pt; margin: 0 0 8pt; text-indent: 0.6em; }
  .meta { text-align: right; font-size: 9pt; margin-bottom: 8pt; }
  .meta td { padding: 0 0 0 10pt; }
  .meta .k { color: #475569; }
  .head { display: flex; justify-content: space-between; gap: 12pt; align-items: flex-start; }
  .billto { flex: 1 1 55%; }
  .billto .name { font-size: 15pt; font-weight: 700; border-bottom: 1.5px solid #1e3a5f; padding-bottom: 2pt; display: inline-block; min-width: 70%; }
  .billto .hon { font-size: 12pt; margin-left: 6pt; font-weight: 400; }
  .billto .sub { font-size: 8.5pt; color: #475569; margin-top: 3pt; }
  .intro { margin: 8pt 0 6pt; font-size: 9.5pt; }
  .issuer { flex: 0 0 41%; position: relative; font-size: 8.8pt; line-height: 1.55; padding-right: 4pt; }
  .issuer .cname { font-size: 11.5pt; font-weight: 700; color: #1e3a5f; }
  .issuer .logo { max-height: 28pt; max-width: 120pt; display: block; margin-bottom: 3pt; }
  .issuer .seal { position: absolute; right: 0; top: 6pt; width: 58pt; height: 58pt; object-fit: contain; opacity: 0.92; }
  .issuer .reg { margin-top: 2pt; font-size: 8.5pt; }
  .amountbox { display: flex; margin: 10pt 0 8pt; border: 1.5px solid #1e3a5f; }
  .amountbox .lbl { background: #1e3a5f; color: #fff; padding: 8pt 14pt; font-weight: 700; font-size: 11pt; display: flex; align-items: center; }
  .amountbox .val { flex: 1; padding: 5pt 14pt; font-size: 21pt; font-weight: 700; color: #1e3a5f; display: flex; align-items: center; }
  .amountbox .val small { font-size: 9pt; font-weight: 400; color: #475569; margin-left: 8pt; }
  .amountbox .due { padding: 5pt 12pt; border-left: 1px solid #cbd5e1; font-size: 9pt; display: flex; flex-direction: column; justify-content: center; }
  .info { width: 100%; border-collapse: collapse; margin-bottom: 8pt; font-size: 9pt; }
  .info th { width: 18%; text-align: left; background: #eef2f7; color: #1e3a5f; padding: 3pt 6pt; border: 1px solid #cbd5e1; font-weight: 700; }
  .info td { padding: 3pt 6pt; border: 1px solid #cbd5e1; }
  table.items { width: 100%; border-collapse: collapse; font-size: 8.8pt; }
  table.items thead { display: table-header-group; }
  table.items th { background: #1e3a5f; color: #fff; font-weight: 700; padding: 4pt 4pt; border: 1px solid #1e3a5f; white-space: nowrap; }
  table.items td { border: 1px solid #cbd5e1; padding: 3.5pt 4pt; vertical-align: top; }
  table.items tr { page-break-inside: avoid; break-inside: avoid; }
  table.items tbody tr:nth-child(even) td { background: #f7f9fc; }
  .r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .c { text-align: center; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .disc td { color: #b91c1c; }
  .bottom { break-inside: avoid; page-break-inside: avoid; margin-top: 8pt; display: flex; gap: 12pt; align-items: flex-start; }
  .bottom .left { flex: 1; }
  table.totals { border-collapse: collapse; width: 46%; font-size: 9pt; }
  table.totals th { text-align: left; background: #eef2f7; color: #1e3a5f; font-weight: 700; padding: 3pt 6pt; border: 1px solid #cbd5e1; white-space: nowrap; }
  table.totals td { text-align: right; padding: 3pt 6pt; border: 1px solid #cbd5e1; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.totals tr.grand th, table.totals tr.grand td { background: #1e3a5f; color: #fff; font-size: 11pt; }
  .box { border: 1px solid #cbd5e1; padding: 5pt 8pt; margin-bottom: 6pt; font-size: 8.8pt; }
  .box h4 { margin: 0 0 2pt; font-size: 9pt; color: #1e3a5f; }
  .note-small { font-size: 7.5pt; color: #64748b; margin-top: 4pt; }
  .draft-mark { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 60pt; color: rgba(220, 38, 38, 0.12); transform: rotate(-20deg); font-weight: 700; }
`;

export function renderInvoiceBody(v: InvoiceView): string {
  const c = v.company;
  const hasReduced = v.items.some((i) => i.taxCategory === "T8");
  const period = v.periodStart || v.periodEnd ? `${warekiDate(v.periodStart)} 〜 ${warekiDate(v.periodEnd)}` : "";
  const rows = v.items
    .map(
      (it, idx) => `<tr class="${it.isDiscount ? "disc" : ""}">
        <td class="c">${idx + 1}</td>
        <td>${esc(it.siteName)}</td>
        <td class="nowrap">${esc(it.workDateText)}</td>
        <td>${esc(it.description)}${it.taxCategory === "T8" ? " ※" : ""}</td>
        <td class="r">${it.isDiscount ? "" : formatQuantity(it.quantityX1000)}</td>
        <td class="c">${it.isDiscount ? "" : esc(it.unit)}</td>
        <td class="r">${it.isDiscount ? "" : yen(it.unitPrice)}</td>
        <td class="c">${esc(taxLabel(it.taxCategory).replace("（軽減）", ""))}</td>
        <td class="r">${yen(it.amount)}</td>
      </tr>`,
    )
    .join("");
  const bd = v.totals.breakdown
    .map((b) => {
      if (b.taxCategory === "EXEMPT") return `<tr><th>非課税対象</th><td>${yen(b.base)}</td></tr>`;
      if (b.taxCategory === "NONTAX") return `<tr><th>不課税対象</th><td>${yen(b.base)}</td></tr>`;
      return `<tr><th>${b.rate}%対象（税抜）</th><td>${yen(b.base)}</td></tr><tr><th>消費税（${b.rate}%）</th><td>${yen(b.tax)}</td></tr>`;
    })
    .join("");
  const bank = v.bank
    ? `<div class="box"><h4>お振込先</h4>${esc(v.bank.bankName)}　${esc(v.bank.branchName)}${v.bank.branchCode ? `（${esc(v.bank.branchCode)}）` : ""}　${esc(v.bank.accountType)}　${esc(v.bank.accountNumber)}<br>口座名義：${esc(v.bank.accountHolder)}</div>`
    : "";
  const notDraft = v.status === "ISSUED" || v.status === "ISSUING";
  return `
  ${notDraft ? "" : `<div class="draft-mark">下書き・プレビュー</div>`}
  <div class="title">請求書</div>
  <table class="meta" align="right"><tr><td class="k">請求日</td><td>${esc(warekiDate(v.issueDate))}</td></tr>
  <tr><td class="k">請求書番号</td><td>${esc(v.invoiceNumber ?? "（発行時に採番）")}${v.version > 1 ? `（第${v.version}版）` : ""}</td></tr></table>
  <div style="clear:both"></div>
  <div class="head">
    <div class="billto">
      ${v.billTo.postalCode || v.billTo.address ? `<div class="sub">${v.billTo.postalCode ? "〒" + esc(v.billTo.postalCode) + " " : ""}${esc(v.billTo.address)}</div>` : ""}
      <div class="name">${esc(v.billTo.name)}<span class="hon">${esc(v.billTo.honorific)}</span></div>
      ${v.billTo.contactName ? `<div class="sub">${esc(v.billTo.contactName)} 様</div>` : ""}
      <div class="intro">下記のとおりご請求申し上げます。</div>
    </div>
    <div class="issuer">
      ${v.logoDataUri ? `<img class="logo" src="${v.logoDataUri}" alt="">` : ""}
      ${v.sealDataUri ? `<img class="seal" src="${v.sealDataUri}" alt="">` : ""}
      <div class="cname">${esc(c.companyName)}</div>
      ${c.tradeName && c.tradeName !== c.companyName ? `<div>${esc(c.tradeName)}</div>` : ""}
      ${c.representative ? `<div>代表 ${esc(c.representative)}</div>` : ""}
      ${c.postalCode || c.address ? `<div>${c.postalCode ? "〒" + esc(c.postalCode) : ""}<br>${esc(c.address)}</div>` : ""}
      ${c.phone || c.fax ? `<div>${c.phone ? "TEL " + esc(c.phone) : ""}${c.fax ? "　FAX " + esc(c.fax) : ""}</div>` : ""}
      ${c.email ? `<div>${esc(c.email)}</div>` : ""}
      ${c.invoiceRegNo ? `<div class="reg">登録番号：${esc(c.invoiceRegNo)}</div>` : ""}
      ${c.issuerName ? `<div>担当：${esc(c.issuerName)}</div>` : ""}
    </div>
  </div>
  <div class="amountbox">
    <div class="lbl">ご請求金額</div>
    <div class="val">${yen(v.totals.total)}-<small>（税込）</small></div>
    <div class="due"><div>お支払期限</div><div style="font-weight:700;font-size:10.5pt">${esc(warekiDate(v.dueDate)) || "―"}</div></div>
  </div>
  <table class="info">
    ${v.subject ? `<tr><th>件名</th><td>${esc(v.subject)}</td></tr>` : ""}
    ${period ? `<tr><th>対象期間</th><td>${esc(period)}</td></tr>` : ""}
    <tr><th>お支払方法</th><td>${esc(v.paymentMethodText)}</td></tr>
  </table>
  <table class="items">
    <thead><tr><th style="width:5%">No.</th><th style="width:17%">現場名</th><th style="width:11%">作業日</th><th>品目・作業内容</th><th style="width:7%">数量</th><th style="width:6%">単位</th><th style="width:11%">単価</th><th style="width:7%">税区分</th><th style="width:12%">金額</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="9" class="c">明細がありません</td></tr>`}</tbody>
  </table>
  <div class="bottom">
    <div class="left">
      ${v.notes ? `<div class="box"><h4>備考</h4>${nl2br(v.notes)}</div>` : ""}
      ${bank}
      ${hasReduced ? `<div class="note-small">※は軽減税率（8%）対象です。</div>` : ""}
      ${v.priceMode === "INCLUSIVE" ? `<div class="note-small">明細の金額は税込で記載しています。</div>` : ""}
    </div>
    <table class="totals">
      <tr><th>小計（税抜）</th><td>${yen(v.totals.subtotal)}</td></tr>
      ${v.totals.discountTotal ? `<tr><th>値引き</th><td>-${yen(v.totals.discountTotal)}</td></tr>` : ""}
      ${bd}
      <tr><th>消費税合計</th><td>${yen(v.totals.taxTotal)}</td></tr>
      <tr class="grand"><th>合計（税込）</th><td>${yen(v.totals.total)}</td></tr>
    </table>
  </div>`;
}

export function renderInvoiceHtml(v: InvoiceView, fontCss: string): string {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(v.invoiceNumber ?? "請求書プレビュー")}</title>
<style>${fontCss}</style><style>${INVOICE_CSS}</style></head><body>${renderInvoiceBody(v)}</body></html>`;
}

/** 一般帳票（一覧表）の印刷用HTML */
export function renderTableReportHtml(title: string, subtitle: string, header: string[], rows: (string | number)[][], fontCss: string, numericCols: number[] = []): string {
  const head = header.map((h) => `<th>${esc(h)}</th>`).join("");
  const body = rows
    .map((r) => `<tr>${r.map((c, i) => `<td class="${numericCols.includes(i) ? "r" : ""}">${esc(typeof c === "number" ? c.toLocaleString("ja-JP") : c)}</td>`).join("")}</tr>`)
    .join("");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${fontCss}</style><style>${INVOICE_CSS}
  @page { size: A4 landscape; margin: 12mm; }
  table.items td { font-size: 8.5pt; }</style></head><body>
  <div class="title" style="font-size:16pt;letter-spacing:0.2em">${esc(title)}</div>
  <div class="meta">${esc(subtitle)}</div>
  <table class="items"><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${header.length}" class="c">データがありません</td></tr>`}</tbody></table>
  </body></html>`;
}
