// 請求書の印刷用HTML。ATF の既存請求書（R8.11.30 城本設備様）の書式を再現：
// 中央の「請求書」、請求先・請求日・請求書番号・件名、発行者と会社角印の枠、ご請求金額（税込）と登録番号、
// お支払期限・お支払方法、紺色見出しの明細表（最低10行）、小計・消費税・合計、備考・振込先の紺帯、下部の管理番号。
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const yen = (n: number) => `${n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("ja-JP")}`;
const wareki = (d: string) => { if (!d) return ""; const [y, m, dd] = d.split("-").map(Number); return `R${y - 2018}.${m}月${dd}日`; };
const slash = (d: string) => (d ? d.replace(/-/g, "/").replace(/\/0(\d)/g, "/$1") : "");

export interface InvoiceDoc {
  number: string;
  issueDate: string;
  dueDate: string | null;
  subject: string;
  clientName: string;
  honorific: string;
  issuer: string;
  company: { name: string; postal: string; address: string; phone: string; regNo: string; bank: string; bankHolder: string };
  items: { description: string; quantity: string; unit: string; unitPrice: number; amount: number }[];
  subtotal: number;
  breakdown: { rate: number; base: number; tax: number }[];
  total: number;
  notes: string;
  paymentMethod: string;
  draft: boolean;
}

export const INVOICE_CSS = `
@page { size: A4; margin: 9mm 12mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Noto Sans JP', sans-serif; color: #222; font-size: 9.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.frame { border: 1px solid #bbb; padding: 4mm 6mm 3mm; position: relative; }
h1 { text-align: center; color: #1f4e79; letter-spacing: .6em; font-size: 20pt; font-weight: 700; margin: 1mm 0 4mm; text-indent: .6em; }
.top { display: grid; grid-template-columns: 1fr 1fr; gap: 0 8mm; }
.kv { display: grid; grid-template-columns: 22mm 1fr; align-items: center; min-height: 7mm; border-bottom: 1px solid #ddd; }
.kv .k { font-weight: 700; }
.kv .v { background: #fffbea; padding: 1mm 3mm; min-height: 6mm; display: flex; align-items: center; justify-content: space-between; }
.intro { margin: 3mm 0 1mm; display: flex; justify-content: space-between; }
.issuer { display: grid; grid-template-columns: 1fr 30mm; margin-left: auto; width: 55%; border: 1.5px solid #222; }
.issuer .co { padding: 2mm 3mm; border-right: 1.5px solid #222; }
.issuer .name { color: #1f4e79; font-size: 15pt; }
.issuer .small { font-size: 7.5pt; line-height: 1.4; }
.issuer .seal { display: flex; align-items: center; justify-content: center; color: #888; font-size: 9pt; }
.amount { display: grid; grid-template-columns: 1fr 1fr; gap: 0 3mm; margin-top: 3mm; }
.amount .box { display: grid; grid-template-columns: 22mm 1fr; align-items: center; background: #dbe9f6; min-height: 11mm; }
.amount .box .l { font-size: 7.5pt; padding-left: 2mm; }
.amount .box .val { font-size: 17pt; text-align: center; color: #1f4e79; }
.amount .reg { display: grid; grid-template-columns: 18mm 1fr; align-items: center; background: #fff2d6; min-height: 11mm; padding-left: 2mm; font-size: 8pt; }
.pay { display: grid; grid-template-columns: 1fr 1fr; gap: 0 3mm; margin: 3mm 0; }
.pay > div { display: grid; grid-template-columns: 22mm 1fr; align-items: center; background: #fffbea; min-height: 9mm; padding: 0 2mm; font-size: 8pt; }
.pay .v { text-align: right; font-size: 10pt; }
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { background: #1f4e79; color: #fff; font-weight: 700; padding: 2.4mm 2mm; border: 1px solid #1f4e79; }
td { border: 1px solid #c9d3df; padding: 1.2mm 2mm; height: 6.6mm; }
tbody tr:nth-child(even) td { background: #f3f7fb; }
tr { break-inside: avoid; }
.c { text-align: center; } .r { text-align: right; font-variant-numeric: tabular-nums; }
.tot { width: 55%; margin-left: auto; break-inside: avoid; }
.tot td { height: auto; padding: 1.4mm 2mm; border: none; border-bottom: 1px solid #ddd; }
.tot tr:last-child td { background: #dbe9f6; color: #1f4e79; }
.band { background: #1f4e79; color: #fff; font-weight: 700; padding: 1mm 2mm; margin-top: 3mm; }
.foot { break-inside: avoid; page-break-inside: avoid; }
.bandbody { border: 1px solid #ccc; border-top: none; padding: 2mm; min-height: 9mm; font-size: 8.5pt; white-space: pre-wrap; break-inside: avoid; }
.draft { position: absolute; top: 40%; left: 0; right: 0; text-align: center; font-size: 54pt; color: rgba(200,30,30,.12); transform: rotate(-18deg); }
.serial { text-align: center; margin-top: 2mm; font-size: 8pt; }
`;

export function renderInvoiceBody(d: InvoiceDoc): string {
  const rows = [...d.items];
  while (rows.length < 10) rows.push({ description: "", quantity: "", unit: "", unitPrice: NaN, amount: NaN });
  const body = rows.map((it, i) => `<tr><td class="c">${i + 1}</td><td>${esc(it.description)}</td><td class="c">${esc(it.quantity)}</td><td class="c">${esc(it.unit)}</td><td class="r">${Number.isNaN(it.unitPrice) ? "" : yen(it.unitPrice)}</td><td class="r">${Number.isNaN(it.amount) ? "" : yen(it.amount)}</td></tr>`).join("");
  const taxRows = d.breakdown.filter((b) => b.rate).map((b) => `<tr><td class="r">消費税（${b.rate}%）</td><td class="r">¥${yen(b.tax)}</td></tr>`).join("");
  return `<div class="frame">${d.draft ? '<div class="draft">下書き</div>' : ""}
  <h1>請求書</h1>
  <div class="top">
    <div class="kv"><span class="k">請求先</span><span class="v"><span>${esc(d.clientName)}</span><span>${esc(d.honorific)}</span></span></div>
    <div class="kv"><span class="k">請求日</span><span class="v">${esc(wareki(d.issueDate))}</span></div>
    <div class="kv"><span class="k">件名</span><span class="v">${esc(d.subject)}</span></div>
    <div class="kv"><span class="k">請求書番号</span><span class="v">${esc(d.number)}</span></div>
  </div>
  <div class="intro"><span>下記のとおりご請求申し上げます。</span><span>発行者:${esc(d.issuer)}</span></div>
  <div class="issuer"><div class="co"><div class="name">${esc(d.company.name)}</div><div class="small">〒${esc(d.company.postal)}<br>${esc(d.company.address)}<br>${esc(d.company.phone)}</div></div><div class="seal">会社角印</div></div>
  <div class="amount"><div class="box"><span class="l">ご請求金額（税込）</span><span class="val">¥${yen(d.total)}</span></div><div class="reg"><span>登録番号（T番号）</span><span>${esc(d.company.regNo || "T")}</span></div></div>
  <div class="pay"><div><span>お支払期限</span><span class="v">${esc(slash(d.dueDate ?? ""))}</span></div><div><span>お支払方法</span><span class="v">${esc(d.paymentMethod)}</span></div></div>
  <table><thead><tr><th style="width:9%">No.</th><th>品目・作業内容</th><th style="width:11%">数量</th><th style="width:9%">単位</th><th style="width:14%">単価（円）</th><th style="width:15%">金額（円）</th></tr></thead><tbody>${body}</tbody></table>
  <table class="tot"><tr><td class="r">小計</td><td class="r">¥${yen(d.subtotal)}</td></tr>${taxRows}<tr><td class="r">合計（税込）</td><td class="r">¥${yen(d.total)}</td></tr></table>
  <div class="foot"><div class="band">備考</div><div class="bandbody">${esc(d.notes)}</div>
  <div class="band">振込先</div><div class="bandbody">${esc(d.company.bank)}\n口座名義：${esc(d.company.bankHolder)}</div></div>
  </div><div class="serial">${esc(d.number)}</div>`;
}

export function renderInvoiceHtml(d: InvoiceDoc, fontCss: string) {
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(d.number)}</title><style>${fontCss}</style><style>${INVOICE_CSS}</style></head><body>${renderInvoiceBody(d)}</body></html>`;
}

/** 請求書総括表（取引先ごと・締日ごとに現場の請求額を一覧） */
export function renderSummaryHtml(p: { clientName: string; closingDate: string; bank: string; bankHolder: string; rows: { label: string; trade: string; amount: number; tax: number; total: number }[] }, fontCss: string) {
  const body = p.rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.trade)}</td><td class="r">${yen(r.amount)}</td><td class="r">${yen(r.tax)}</td><td class="r">${yen(r.total)}</td><td></td><td></td></tr>`).join("");
  const sum = p.rows.reduce((a, r) => ({ amount: a.amount + r.amount, tax: a.tax + r.tax, total: a.total + r.total }), { amount: 0, tax: 0, total: 0 });
  const [y, m, d] = p.closingDate.split("-").map(Number);
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>請求書総括表</title><style>${fontCss}</style><style>${INVOICE_CSS}
  .hd{display:grid;grid-template-columns:1fr 1fr;gap:4mm;margin-bottom:4mm}.hd div{border:1px solid #ccc;padding:2mm}</style></head><body>
  <h1 style="letter-spacing:.3em">請求書総括表</h1>
  <div class="hd"><div><b>社名・請求先</b><br>${esc(p.clientName)}</div><div>締日：令和${y - 2018}年${m}月${d}日<br><b>振込先</b><br>${esc(p.bank)}<br>口座名義：${esc(p.bankHolder)}</div></div>
  <table><thead><tr><th>事業番号・物件名</th><th>担当者・工種</th><th>金額</th><th>消費税</th><th>税込金額</th><th>備考</th><th>確認</th></tr></thead><tbody>${body}
  <tr><td></td><td class="r"><b>1ページ計</b></td><td class="r">${yen(sum.amount)}</td><td class="r">${yen(sum.tax)}</td><td class="r">${yen(sum.total)}</td><td></td><td></td></tr></tbody></table>
  <table class="tot" style="margin-top:4mm"><tr><td class="r">請求合計額</td><td class="r">¥${yen(sum.total)}</td></tr></table></body></html>`;
}
