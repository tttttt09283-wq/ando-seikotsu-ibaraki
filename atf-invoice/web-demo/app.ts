// ATF請求書管理 ブラウザ体験版（URLで触れるデモ）
// 本番アプリと同じ計算・日付・入金判定・請求書レイアウトのコード（src/lib）をそのまま使う。
// データは見ている人のブラウザ内だけ（localStorage）。サーバーへは何も送らない。
import { calcInvoice, parseQuantity, formatQuantity, lineAmount, yen, taxLabel, type Rounding } from "../src/lib/money";
import { todayJST, calcDueDate, addDays, addMonths, parts, monthStart, monthEnd, ymd, isBankHoliday, termsLabel, diffDays, jpDate } from "../src/lib/dates";
import { invoiceBalance, statusTone, AGING_LABEL, type AgingBucket } from "../src/lib/payment-status";
import { aggregateWorkLogs, workLogTotal, type WorkLogLike } from "../src/lib/worklog-calc";
import { renderInvoiceBody, INVOICE_CSS, esc } from "../src/lib/invoice-html";
import { buildMessage, DEFAULT_REMIND_LINE, DEFAULT_SEND_LINE } from "../src/lib/messages";
import { formatInvoiceNumber, sequenceScope } from "../src/lib/numbering";

type Item = { siteName: string; workDateText: string; description: string; quantity: string; unit: string; unitPrice: number; taxCategory: string; isDiscount: boolean };
type Customer = { id: number; name: string; honorific: string; closingDay: number; payMonths: number; payDay: number; holidayAdjust: string; unitPrice: number; feeBearer: string };
type Site = { id: number; name: string; customerId: number };
type WorkLog = { id: number; workDate: string; customerId: number; siteId: number | null; description: string; manDaysX1000: number; unitPrice: number; transport: number; invoiceId: number | null };
type Alloc = { paymentId: number; amount: number; status: string };
type Adj = { id: number; amount: number; status: string };
type Invoice = { id: number; status: string; number: string | null; version: number; customerId: number; billToName: string; honorific: string; issueDate: string; subject: string; periodStart: string; periodEnd: string; dueDate: string; items: Item[]; workLogIds: number[]; sendStatus: string; allocations: Alloc[]; adjustments: Adj[] };
type Payment = { id: number; date: string; amount: number; customerId: number; status: string };
type State = { v: number; seq: Record<string, number>; nextId: number; customers: Customer[]; sites: Site[]; logs: WorkLog[]; invoices: Invoice[]; payments: Payment[] };

const KEY = "atf-web-demo-v1";
const TODAY = todayJST();
const ROUNDING: Rounding = "ROUND";
const COMPANY = { companyName: "デモ設備サービス", tradeName: "", representative: "見本 太郎", issuerName: "見本", postalCode: "000-0000", address: "（デモ）大阪府どこか市1-2-3", phone: "00-0000-0000", fax: "", email: "", invoiceRegNo: "" };
const BANK = { bankName: "デモ銀行", branchName: "見本支店", branchCode: "000", accountType: "普通", accountNumber: "0000000", accountHolder: "ﾃﾞﾓｾﾂﾋﾞｻｰﾋﾞｽ" };
const NUMSET = { numberFormat: "YM", numberPrefix: "INV", numberDigits: 4, fiscalStartMonth: 1 };

let S: State;
const id = () => S.nextId++;
const cust = (cid: number) => S.customers.find((c) => c.id === cid)!;
const site = (sid: number | null) => S.sites.find((s) => s.id === sid);

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 保存できなくても動く */ }
}
function load(): State | null {
  try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}

function logLike(w: WorkLog): WorkLogLike {
  return { id: w.id, workDate: w.workDate, siteId: w.siteId, siteName: site(w.siteId)?.name ?? "", description: w.description, manDaysX1000: w.manDaysX1000, unitPrice: w.unitPrice, taxCategory: "T10", expenses: w.transport ? [{ kind: "TRANSPORT", label: "", amount: w.transport }] : [] };
}
function itemsCalc(items: Item[]) {
  return calcInvoice(items.map((i) => { let q = 0; try { q = parseQuantity(i.quantity || "0"); } catch { q = 0; } return { quantityX1000: q, unitPrice: Number(i.unitPrice) || 0, taxCategory: i.taxCategory, isDiscount: i.isDiscount }; }), { rounding: ROUNDING });
}
function bal(inv: Invoice) {
  return invoiceBalance({ total: itemsCalc(inv.items).total, status: inv.status, dueDate: inv.dueDate, allocations: inv.allocations, adjustments: inv.adjustments }, TODAY);
}
function issue(inv: Invoice) {
  const scope = sequenceScope(inv.issueDate, NUMSET);
  S.seq[scope] = (S.seq[scope] ?? 0) + 1;
  inv.number = formatInvoiceNumber(inv.issueDate, S.seq[scope], NUMSET);
  inv.status = "ISSUED";
  inv.version = 1;
  for (const w of S.logs) if (inv.workLogIds.includes(w.id)) w.invoiceId = inv.id;
}
function draftFromLogs(cid: number, logIds: number[], issueDate: string): Invoice {
  const c = cust(cid);
  const logs = S.logs.filter((w) => logIds.includes(w.id)).sort((a, b) => a.workDate.localeCompare(b.workDate));
  const items = aggregateWorkLogs(logs.map(logLike), "SITE_PRICE").map((i) => ({ siteName: i.siteName, workDateText: i.workDateText, description: i.description, quantity: formatQuantity(i.quantityX1000).replace(/,/g, ""), unit: i.unit, unitPrice: i.unitPrice, taxCategory: i.taxCategory, isDiscount: false }));
  const end = logs.at(-1)!.workDate;
  const [, m] = parts(end);
  return { id: id(), status: "DRAFT", number: null, version: 0, customerId: cid, billToName: c.name, honorific: c.honorific, issueDate, subject: `${m}月分 工事代金`, periodStart: logs[0].workDate, periodEnd: end, dueDate: calcDueDate(end, c), items, workLogIds: logIds, sendStatus: "UNSENT", allocations: [], adjustments: [] };
}
function pay(invId: number, amount: number, date: string, fee: number, feeMode: string) {
  const inv = S.invoices.find((i) => i.id === invId)!;
  const p: Payment = { id: id(), date, amount, customerId: inv.customerId, status: "ACTIVE" };
  S.payments.push(p);
  const out = bal(inv).outstanding;
  inv.allocations.push({ paymentId: p.id, amount: Math.min(amount, out), status: "ACTIVE" });
  if (fee > 0 && feeMode !== "NONE") inv.adjustments.push({ id: id(), amount: fee, status: feeMode });
}

function seed(): State {
  S = { v: 1, seq: {}, nextId: 1, customers: [], sites: [], logs: [], invoices: [], payments: [] };
  const mk = (name: string, closingDay: number, payMonths: number, payDay: number, unitPrice: number, feeBearer: string) => { const c = { id: id(), name, honorific: "御中", closingDay, payMonths, payDay, holidayAdjust: "NONE", unitPrice, feeBearer }; S.customers.push(c); return c; };
  const cs = [mk("見本建設（デモ）", 31, 1, 31, 18000, "CUSTOMER"), mk("サンプル工業（デモ）", 20, 1, 20, 20000, "CUSTOMER"), mk("テスト設備（デモ）", 31, 2, 10, 18000, "US")];
  const [ty, tm] = parts(TODAY);
  for (let k = -3; k <= 0; k++) {
    const [y, m] = addMonths(ty, tm, k);
    cs.forEach((c, i) => {
      const s = { id: id(), name: `${["松原", "摂津", "吹田"][i]}現場（${m}月）`, customerId: c.id };
      S.sites.push(s);
      for (let d = 2 + i; d <= 27; d += 4) {
        const date = ymd(y, m, d);
        if (isBankHoliday(date) || date > TODAY) continue;
        S.logs.push({ id: id(), workDate: date, customerId: c.id, siteId: s.id, description: ["配管工事", "設備工事", "空調設置"][i], manDaysX1000: i === 1 ? 1500 : 1000, unitPrice: c.unitPrice, transport: d % 8 === 2 ? 1015 : 0, invoiceId: null });
      }
      if (k === 0) return;
      const ids = S.logs.filter((w) => w.customerId === c.id && !w.invoiceId).map((w) => w.id);
      if (!ids.length) return;
      const inv = draftFromLogs(c.id, ids, monthEnd(y, m));
      S.invoices.push(inv);
      issue(inv);
      inv.sendStatus = "SENT";
      const total = itemsCalc(inv.items).total;
      if (k <= -2) pay(inv.id, i === 2 ? total - 440 : total, inv.dueDate < TODAY ? inv.dueDate : TODAY, i === 2 ? 440 : 0, "APPROVED");
      else if (i === 0) pay(inv.id, 50000, TODAY, 0, "NONE");
    });
  }
  return S;
}

// ---------- 画面 ----------
const app = document.getElementById("app")!;
const W = ["日", "月", "火", "水", "木", "金", "土"];
let editing: Invoice | null = null;

function badge(t: string, tone: string) { return `<span class="bd ${tone}">${esc(t)}</span>`; }
function invBadge(inv: Invoice) {
  if (inv.status === "DRAFT") return badge("下書き", "gray");
  const t = statusTone(bal(inv), inv.status);
  return badge(t.label, t.tone);
}
function stat(label: string, value: string, sub = "", tone = "") { return `<div class="st"><div class="sl">${esc(label)}</div><div class="sv ${tone}">${esc(value)}</div>${sub ? `<div class="ss">${esc(sub)}</div>` : ""}</div>`; }
function custOpts(sel?: number) { return S.customers.map((c) => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(c.name)}</option>`).join(""); }

function viewHome() {
  const [y, m] = parts(TODAY);
  const ms = monthStart(y, m), me = monthEnd(y, m);
  const issued = S.invoices.filter((i) => i.status === "ISSUED");
  const month = issued.filter((i) => i.issueDate >= ms && i.issueDate <= me);
  const billed = month.reduce((s, i) => s + itemsCalc(i.items).total, 0);
  const received = S.payments.filter((p) => p.status === "ACTIVE" && p.date >= ms && p.date <= me).reduce((s, p) => s + p.amount, 0);
  const outAll = issued.reduce((s, i) => s + Math.max(0, bal(i).outstanding), 0);
  const overdue = issued.filter((i) => bal(i).overdue).reduce((s, i) => s + bal(i).outstanding, 0);
  const unbilled = S.logs.filter((w) => !w.invoiceId);
  const exp30 = issued.filter((i) => bal(i).outstanding > 0 && i.dueDate >= TODAY && i.dueDate <= addDays(TODAY, 30)).reduce((s, i) => s + bal(i).outstanding, 0);
  const months: { label: string; b: number; r: number }[] = [];
  for (let k = -5; k <= 0; k++) {
    const [yy, mm] = addMonths(y, m, k);
    const a = monthStart(yy, mm), z = monthEnd(yy, mm);
    months.push({ label: `${mm}月`, b: issued.filter((i) => i.issueDate >= a && i.issueDate <= z).reduce((s, i) => s + itemsCalc(i.items).total, 0), r: S.payments.filter((p) => p.status === "ACTIVE" && p.date >= a && p.date <= z).reduce((s, p) => s + p.amount, 0) });
  }
  const max = Math.max(1, ...months.flatMap((x) => [x.b, x.r]));
  const notices = [
    ...issued.filter((i) => bal(i).overdue).map((i) => `${badge("期限超過", "red")} ${esc(i.number!)} ${esc(i.billToName)} 未入金 ${yen(bal(i).outstanding)}`),
    ...issued.filter((i) => { const b = bal(i); return b.outstanding > 0 && !b.overdue && diffDays(TODAY, i.dueDate) <= 7; }).map((i) => `${badge("期限が近い", "orange")} ${esc(i.number!)} ${esc(i.billToName)} 期限 ${esc(i.dueDate)}`),
    ...issued.filter((i) => i.adjustments.some((a) => a.status === "PENDING")).map((i) => `${badge("確認待ちの差額", "orange")} ${esc(i.number!)} 振込手数料の承認待ち`),
    ...(unbilled.length ? [`${badge("未請求の日報", "gray")} ${unbilled.length}件（作業金額 ${yen(unbilled.reduce((s, w) => s + workLogTotal(logLike(w)), 0))}）`] : []),
  ];
  return `<h1>ホーム</h1><p class="lead">今日：${esc(TODAY)}（${W[new Date(TODAY).getUTCDay()]}）</p>
  <div class="qa"><a class="btn big" href="#worklog">今日の日報を入力</a><a class="btn big sec" href="#invoice-new">新規請求書</a><a class="btn big sec" href="#bulk">月末一括請求</a><a class="btn big sec" href="#payments">入金チェック</a></div>
  <div class="stats">${stat("今月の請求総額（税込）", yen(billed), `発行 ${month.length}件`)}${stat("今月の入金総額（実入金）", yen(received), "入金日基準", "green")}${stat("未入金残高（全期間）", yen(outAll), "", "orange")}${stat("支払期限超過", yen(overdue), "", overdue ? "red" : "")}${stat("未請求の日報", `${unbilled.length}件`)}${stat("今後30日の入金予定", yen(exp30), "期限超過分は含まない")}</div>
  <div class="cols"><section class="card"><h2>お知らせ</h2>${notices.length ? `<ul class="nl">${notices.map((n) => `<li>${n}</li>`).join("")}</ul>` : "<p class=muted>お知らせはありません</p>"}</section>
  <section class="card"><h2>月別 請求額と入金額</h2><div class="bars">${months.map((x) => `<div class="br"><span class="bl">${x.label}</span><div class="bt"><i style="width:${(x.b / max) * 100}%"></i><b style="width:${(x.r / max) * 100}%"></b></div><span class="bv">${yen(x.b)}<br><small>${yen(x.r)}</small></span></div>`).join("")}</div><p class="legend"><i></i>請求額（税込）　<b></b>入金額</p></section></div>`;
}

function viewWorklog() {
  const c = S.customers[0];
  return `<h1>日報入力</h1><p class="lead">取引先・現場・人工数を選んで「登録する」。単価は取引先から自動で入ります。</p>
  <form class="card form" id="wlf">
    <label>作業日<input type="date" name="date" value="${TODAY}" required></label>
    <label>取引先<select name="cid" id="wl-cid">${custOpts(c.id)}</select></label>
    <label>現場名<input name="site" list="sitelist" placeholder="例：松原現場" id="wl-site"><datalist id="sitelist">${S.sites.map((s) => `<option value="${esc(s.name)}">`).join("")}</datalist></label>
    <label>作業内容<input name="desc" value="配管工事"></label>
    <div class="fld"><span>人工数</span><div class="row"><input name="md" id="wl-md" value="1" inputmode="decimal" class="w5">${["0.5", "1", "1.5", "2"].map((q) => `<button type="button" class="btn sm sec" data-md="${q}">${q}</button>`).join("")}</div></div>
    <label>人工単価（円）<input name="price" id="wl-price" value="${c.unitPrice}" inputmode="numeric"></label>
    <label>交通費（円）<input name="tr" id="wl-tr" value="" inputmode="numeric" placeholder="0"></label>
    <div class="sum" id="wl-sum"></div>
    <button class="btn big" type="submit">登録する</button>
  </form>`;
}
function wlSum() {
  const f = document.getElementById("wlf") as HTMLFormElement | null;
  if (!f) return;
  const fd = new FormData(f);
  let q = 0; let err = "";
  try { q = parseQuantity(String(fd.get("md") || "0")); } catch { err = "人工数は 0.5 のような数字で入力してください"; }
  const labor = lineAmount(q, Number(fd.get("price")) || 0);
  const tr = Number(fd.get("tr")) || 0;
  document.getElementById("wl-sum")!.innerHTML = err ? `<span class="red">${err}</span>` : `人工 ${formatQuantity(q)} × ${yen(Number(fd.get("price")) || 0)} = ${yen(labor)}　＋交通費 ${yen(tr)}　＝ <b>${yen(labor + tr)}</b>（税抜）`;
}

function viewWorklogs() {
  const rows = [...S.logs].sort((a, b) => b.workDate.localeCompare(a.workDate)).slice(0, 80);
  const groups = new Map<number, number[]>();
  for (const w of S.logs) if (!w.invoiceId && !S.invoices.some((i) => i.status === "DRAFT" && i.workLogIds.includes(w.id))) groups.set(w.customerId, [...(groups.get(w.customerId) ?? []), w.id]);
  return `<h1>日報一覧</h1>
  <div class="qa">${[...groups].map(([cid, ids]) => `<button class="btn sm warn" data-act="from-logs" data-cid="${cid}">${esc(cust(cid).name)}：未請求${ids.length}件から請求書を作る</button>`).join("") || "<span class=muted>未請求の日報はありません</span>"}</div>
  <div class="tw"><table><thead><tr><th>作業日</th><th>取引先</th><th>現場</th><th class="n">人工</th><th class="n">合計（税抜）</th><th>請求</th></tr></thead><tbody>
  ${rows.map((w) => { const inDraft = S.invoices.some((i) => i.status === "DRAFT" && i.workLogIds.includes(w.id)); return `<tr><td>${w.workDate}（${W[new Date(w.workDate).getUTCDay()]}）</td><td>${esc(cust(w.customerId).name)}</td><td>${esc(site(w.siteId)?.name ?? "")}</td><td class="n">${formatQuantity(w.manDaysX1000)}</td><td class="n">${yen(workLogTotal(logLike(w)))}</td><td>${w.invoiceId ? badge("請求済み", "green") : inDraft ? badge("請求書作成中", "yellow") : badge("未請求", "orange")}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

function viewBulk() {
  const [y, m] = parts(TODAY);
  const rows = S.customers.map((c) => {
    const end = c.closingDay >= 31 ? monthEnd(y, m) : ymd(y, m, c.closingDay);
    const logs = S.logs.filter((w) => w.customerId === c.id && !w.invoiceId && w.workDate <= end && !S.invoices.some((i) => i.status === "DRAFT" && i.workLogIds.includes(w.id)));
    const t = calcInvoice(aggregateWorkLogs(logs.map(logLike), "SITE_PRICE"), { rounding: ROUNDING });
    return { c, logs, t, end };
  }).filter((r) => r.logs.length);
  return `<h1>月末一括請求書作成</h1><p class="lead">未請求の日報を取引先ごとに集計しました。確認してから下書きを作ります（自動では発行しません）。</p>
  ${rows.length ? `<div class="tw"><table><thead><tr><th>作成</th><th>取引先</th><th>締め・支払</th><th class="n">日報</th><th class="n">税抜</th><th class="n">消費税</th><th class="n">税込</th><th>支払期限</th></tr></thead><tbody>
  ${rows.map((r) => `<tr><td><input type="checkbox" class="bk" value="${r.c.id}" checked aria-label="${esc(r.c.name)}"></td><td><b>${esc(r.c.name)}</b></td><td>${esc(termsLabel(r.c))}</td><td class="n">${r.logs.length}件</td><td class="n">${yen(r.t.subtotal)}</td><td class="n">${yen(r.t.taxTotal)}</td><td class="n"><b>${yen(r.t.total)}</b></td><td>${calcDueDate(r.end, r.c)}</td></tr>`).join("")}
  </tbody></table></div><p><button class="btn big" data-act="bulk-create">選んだ取引先の下書きを一括作成</button></p>` : `<p class="card muted">未請求の日報はありません。「日報入力」で登録してみてください。</p>`}`;
}

function viewInvoices() {
  const rows = [...S.invoices].filter((i) => i.status !== "CANCELLED").sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.id - a.id);
  return `<h1>請求書一覧</h1><div class="qa"><a class="btn" href="#invoice-new">＋ 新規作成</a></div>
  <div class="tw"><table><thead><tr><th>入金</th><th>請求書番号</th><th>請求日</th><th>取引先</th><th class="n">税込請求額</th><th>支払期限</th><th>送付</th><th class="n">未入金残高</th><th>状況</th></tr></thead><tbody>
  ${rows.map((i) => { const b = bal(i); const can = i.status === "ISSUED" && b.outstanding > 0; return `<tr><td>${can ? `<button class="chk" data-act="pay" data-id="${i.id}" title="入金チェック" aria-label="入金チェック"></button>` : i.status === "ISSUED" && b.payStatus === "PAID" ? `<span class="chk on">✓</span>` : ""}</td><td><a href="#invoice-${i.id}"><b>${esc(i.number ?? `下書き #${i.id}`)}</b></a></td><td>${i.issueDate}</td><td>${esc(i.billToName)}</td><td class="n"><b>${yen(itemsCalc(i.items).total)}</b></td><td class="${b.overdue ? "red" : ""}">${i.dueDate}</td><td>${i.status === "ISSUED" ? (i.sendStatus === "SENT" ? badge("送付済み", "green") : badge("未送付", "orange")) : ""}</td><td class="n">${b.outstanding ? yen(b.outstanding) : "-"}</td><td>${invBadge(i)}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

function viewPayments() {
  const issued = S.invoices.filter((i) => i.status === "ISSUED");
  const aging = new Map<AgingBucket, number>();
  for (const i of issued) { const b = bal(i); if (b.agingBucket) aging.set(b.agingBucket, (aging.get(b.agingBucket) ?? 0) + b.outstanding); }
  const t = issued.reduce((a, i) => { const b = bal(i); a.billed += b.billed; a.paid += b.paid; a.out += Math.max(0, b.outstanding); return a; }, { billed: 0, paid: 0, out: 0 });
  const rows = [...issued].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return `<h1>入金管理</h1><p class="lead">□を押すと入金確認画面が開きます。確認ボタンで入金が登録されます。</p>
  <div class="stats">${stat("請求総額", yen(t.billed))}${stat("入金充当額", yen(t.paid), `入金率 ${t.billed ? ((t.paid / t.billed) * 100).toFixed(1) + "%" : "算出不可"}`, "green")}${stat("未入金残高", yen(t.out), "", "orange")}</div>
  <section class="card"><h2>未入金の経過期間</h2><ul class="ag">${(Object.keys(AGING_LABEL) as AgingBucket[]).map((k) => `<li><span>${AGING_LABEL[k]}</span><b class="${k !== "BEFORE_DUE" && aging.get(k) ? "red" : ""}">${yen(aging.get(k) ?? 0)}</b></li>`).join("")}</ul></section>
  <div class="tw"><table><thead><tr><th>入金</th><th>取引先</th><th>請求書番号</th><th class="n">請求額</th><th>支払期限</th><th class="n">入金額</th><th class="n">未入金残高</th><th>経過</th><th>状況</th></tr></thead><tbody>
  ${rows.map((i) => { const b = bal(i); const tone = b.overdue ? "r-red" : b.payStatus === "PAID" ? "r-green" : b.payStatus === "PARTIAL" ? "r-yellow" : "r-orange"; return `<tr class="${tone}"><td>${b.outstanding > 0 ? `<button class="chk" data-act="pay" data-id="${i.id}" aria-label="入金チェック"></button>` : "<span class=green>✓ 済</span>"}</td><td>${esc(i.billToName)}</td><td><a href="#invoice-${i.id}">${esc(i.number!)}</a></td><td class="n">${yen(itemsCalc(i.items).total)}</td><td>${i.dueDate}</td><td class="n">${b.paid ? yen(b.paid) : "-"}</td><td class="n"><b>${b.outstanding ? yen(b.outstanding) : "-"}</b></td><td>${b.outstanding > 0 ? (b.overdue ? `${b.overdueDays}日超過` : diffDays(TODAY, i.dueDate) === 0 ? "本日期限" : `あと${diffDays(TODAY, i.dueDate)}日`) : "-"}</td><td>${invBadge(i)}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

function viewCustomers() {
  return `<h1>取引先管理</h1><p class="lead">締め日・支払条件から支払期限を自動計算します。</p><div class="tw"><table><thead><tr><th>会社名</th><th>支払条件</th><th>標準単価</th><th>振込手数料</th><th class="n">未入金残高</th></tr></thead><tbody>
  ${S.customers.map((c) => `<tr><td><b>${esc(c.name)}</b> ${esc(c.honorific)}</td><td>${esc(termsLabel(c))}</td><td>${yen(c.unitPrice)}</td><td>${c.feeBearer === "US" ? "当方負担" : "先方負担"}</td><td class="n">${yen(S.invoices.filter((i) => i.customerId === c.id && i.status === "ISSUED").reduce((s, i) => s + Math.max(0, bal(i).outstanding), 0))}</td></tr>`).join("")}
  </tbody></table></div>`;
}

// ---------- 請求書（作成・編集・詳細） ----------
function newInvoice(): Invoice {
  const c = S.customers[0];
  return { id: 0, status: "DRAFT", number: null, version: 0, customerId: c.id, billToName: c.name, honorific: "御中", issueDate: TODAY, subject: "", periodStart: "", periodEnd: "", dueDate: calcDueDate(TODAY, c), items: [{ siteName: "", workDateText: "", description: "作業費", quantity: "1", unit: "人工", unitPrice: c.unitPrice, taxCategory: "T10", isDiscount: false }], workLogIds: [], sendStatus: "UNSENT", allocations: [], adjustments: [] };
}
function viewEditor(inv: Invoice) {
  editing = inv;
  const it = (i: Item, n: number) => `<div class="it" data-i="${n}"><div class="ith"><b>No.${n + 1}${i.isDiscount ? "（値引き）" : ""}</b><span><button type="button" class="ic" data-act="up" data-i="${n}" aria-label="上へ">↑</button><button type="button" class="ic" data-act="down" data-i="${n}" aria-label="下へ">↓</button><button type="button" class="ic" data-act="dup" data-i="${n}" aria-label="複製">⧉</button><button type="button" class="ic red" data-act="del" data-i="${n}" aria-label="削除">✕</button></span></div>
    <div class="itg"><label class="w2">品目・作業内容<input data-f="description" value="${esc(i.description)}"></label><label>現場名<input data-f="siteName" value="${esc(i.siteName)}"></label><label>作業日<input data-f="workDateText" value="${esc(i.workDateText)}"></label>
    <label>数量<input data-f="quantity" value="${esc(i.quantity)}" inputmode="decimal" ${i.isDiscount ? "disabled" : ""}></label><label>単位<select data-f="unit">${["人工", "日", "時間", "式", "個", "回", "m", "その他"].map((u) => `<option ${u === i.unit ? "selected" : ""}>${u}</option>`).join("")}</select></label><label>${i.isDiscount ? "値引き額" : "単価"}<input data-f="unitPrice" value="${i.unitPrice}" inputmode="numeric"></label><label>税区分<select data-f="taxCategory">${["T10", "T8", "EXEMPT", "NONTAX"].map((t) => `<option value="${t}" ${t === i.taxCategory ? "selected" : ""}>${taxLabel(t)}</option>`).join("")}</select></label><div class="amt" data-amt="${n}"></div></div></div>`;
  return `<h1>${inv.id ? "請求書の編集（下書き）" : "請求書作成"}</h1>
  <div class="tabs"><button class="btn sm" data-act="tab-form">入力</button><button class="btn sm sec" data-act="tab-prev">プレビュー</button></div>
  <div class="ed"><form class="edf" id="edf">
    <section class="card"><h2>請求先・基本情報</h2><div class="g2">
      <label>請求先（取引先）<select data-h="customerId">${custOpts(inv.customerId)}</select></label>
      <label>宛名<input data-h="billToName" value="${esc(inv.billToName)}"></label>
      <label>件名<input data-h="subject" value="${esc(inv.subject)}" placeholder="例：11月分 工事代金"></label>
      <label>請求日<input type="date" data-h="issueDate" value="${inv.issueDate}"></label>
      <label>対象期間（開始）<input type="date" data-h="periodStart" value="${inv.periodStart}"></label>
      <label>対象期間（終了）<input type="date" data-h="periodEnd" value="${inv.periodEnd}"></label>
      <label>支払期限<input type="date" data-h="dueDate" value="${inv.dueDate}"><small>取引先の支払条件から自動計算</small></label>
      <label>請求書番号<input value="発行時に自動で採番" disabled></label></div></section>
    <section class="card"><h2>明細</h2><div id="items">${inv.items.map(it).join("")}</div>
      <div class="row"><button type="button" class="btn sm sec" data-act="add">＋ 行を追加</button><button type="button" class="btn sm sec" data-act="add-disc">値引き行</button><button type="button" class="btn sm sec" data-act="add-tr">交通費</button></div></section>
    <section class="card"><h2>合計（リアルタイム計算）</h2><div id="tot"></div></section>
    <div class="bar"><button type="button" class="btn sec" data-act="save-draft">下書き保存</button><button type="button" class="btn" data-act="issue">確認して正式発行</button></div>
  </form><div class="pv" id="pvw"><div class="pvh">プレビュー（A4）</div><div id="pv"></div></div></div>`;
}
function readEditor() {
  if (!editing) return;
  const f = document.getElementById("edf");
  if (!f) return;
  f.querySelectorAll<HTMLInputElement>("[data-h]").forEach((el) => {
    const k = el.dataset.h as keyof Invoice;
    if (k === "customerId") {
      const cid = Number(el.value);
      if (cid !== editing!.customerId) {
        const c = cust(cid);
        editing!.customerId = cid; editing!.billToName = c.name;
        editing!.dueDate = calcDueDate(editing!.periodEnd || editing!.issueDate, c);
        (f.querySelector('[data-h="billToName"]') as HTMLInputElement).value = c.name;
        (f.querySelector('[data-h="dueDate"]') as HTMLInputElement).value = editing!.dueDate;
      }
    } else (editing as unknown as Record<string, unknown>)[k] = el.value;
  });
  f.querySelectorAll<HTMLElement>(".it").forEach((row) => {
    const n = Number(row.dataset.i);
    row.querySelectorAll<HTMLInputElement>("[data-f]").forEach((el) => {
      const k = el.dataset.f as keyof Item;
      (editing!.items[n] as unknown as Record<string, unknown>)[k] = k === "unitPrice" ? Number(String(el.value).normalize("NFKC").replace(/[^\d]/g, "")) || 0 : el.value;
    });
  });
}
function refreshEditor() {
  if (!editing) return;
  const t = itemsCalc(editing.items);
  t.lineAmounts.forEach((a, n) => { const el = document.querySelector(`[data-amt="${n}"]`); if (el) el.textContent = yen(a); });
  const tot = document.getElementById("tot");
  if (tot) tot.innerHTML = `<dl class="tl"><dt>税抜小計</dt><dd>${yen(t.subtotal)}</dd>${t.discountTotal ? `<dt>値引き</dt><dd class="red">-${yen(t.discountTotal)}</dd>` : ""}${t.breakdown.map((b) => `<dt class="muted">${b.rate ? `${b.rate}%対象／消費税` : b.taxCategory === "EXEMPT" ? "非課税対象" : "不課税対象"}</dt><dd class="muted">${yen(b.base)}${b.rate ? `／${yen(b.tax)}` : ""}</dd>`).join("")}<dt class="gt">税込合計</dt><dd class="gt">${yen(t.total)}</dd></dl><p class="muted small">消費税は税率ごとに合計してから1回だけ端数処理（四捨五入）しています。</p>`;
  renderPreview(document.getElementById("pv"), editing);
}

const PREVIEW_CSS = INVOICE_CSS.replace(/@page[^}]*}/, "").replace(/html, body \{[^}]*}/, "").replace(/body \{/, ".pg {").replace("position: fixed;", "position: absolute;");
function renderPreview(host: HTMLElement | null, inv: Invoice) {
  if (!host) return;
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const t = itemsCalc(inv.items);
  const items = inv.items.map((i, n) => { let q = 0; try { q = parseQuantity(i.quantity || "0"); } catch { /* 0 */ } return { ...i, quantityX1000: q, amount: t.lineAmounts[n] }; });
  const body = renderInvoiceBody({ invoiceNumber: inv.number, version: inv.version, status: inv.status, issueDate: inv.issueDate, dueDate: inv.dueDate || null, subject: inv.subject, periodStart: inv.periodStart || null, periodEnd: inv.periodEnd || null, paymentMethodText: "銀行振込", notes: "", billTo: { name: inv.billToName, honorific: inv.honorific, contactName: "", postalCode: "", address: "" }, company: COMPANY, bank: BANK, sealDataUri: null, logoDataUri: null, items, totals: t, priceMode: "EXCLUSIVE" });
  const w = host.clientWidth || 600;
  const scale = Math.min(1, w / 760);
  root.innerHTML = `<style>${PREVIEW_CSS} .pg{position:relative;width:760px;padding:28px 30px;background:#fff;transform:scale(${scale});transform-origin:top left;font-family:'Noto Sans JP',sans-serif;color:#1f2937;font-size:9.5pt;line-height:1.5}.wrap{height:${Math.ceil(1075 * scale)}px;overflow:hidden}</style><div class="wrap"><div class="pg">${body}</div></div>`;
}

function viewInvoice(inv: Invoice) {
  const b = bal(inv);
  const c = cust(inv.customerId);
  const total = itemsCalc(inv.items).total;
  const msgInv = { billToName: inv.billToName, honorific: inv.honorific, contactName: "", invoiceNumber: inv.number, issueDate: inv.issueDate, total, outstanding: b.outstanding, dueDate: inv.dueDate, periodEnd: inv.periodEnd || null };
  const pend = inv.adjustments.filter((a) => a.status === "PENDING");
  return `<h1>${esc(inv.number ? `請求書 ${inv.number}` : `請求書（下書き #${inv.id}）`)}</h1>
  <p class="lead">${esc(inv.billToName)} ${esc(inv.honorific)}　${invBadge(inv)} ${inv.status === "ISSUED" ? (inv.sendStatus === "SENT" ? badge("送付済み", "green") : badge("未送付", "orange")) : ""}</p>
  <div class="qa">${inv.status === "DRAFT" ? `<a class="btn" href="#edit-${inv.id}">編集</a><button class="btn" data-act="issue-id" data-id="${inv.id}">正式発行</button><button class="btn sec" data-act="discard" data-id="${inv.id}">下書きを破棄</button>` : ""}${inv.status === "ISSUED" && b.outstanding > 0 ? `<button class="btn ok" data-act="pay" data-id="${inv.id}">入金を登録</button>` : ""}${inv.status === "ISSUED" && inv.sendStatus !== "SENT" ? `<button class="btn sec" data-act="sent" data-id="${inv.id}">送付済みにする</button>` : ""}</div>
  <div class="ed"><div><div class="pv"><div id="pv"></div></div><p class="muted small">本番アプリでは、正式発行の時点でこの内容のPDFを「請求書/年/月/取引先」フォルダへ自動保存し、ハッシュ値を記録します（体験版では保存しません）。</p></div>
  <div>${inv.status === "ISSUED" ? `<section class="card"><h2>入金状況</h2><dl class="tl"><dt>請求額</dt><dd>${yen(total)}</dd><dt>入金充当額</dt><dd class="green">${yen(b.paid)}</dd>${b.adjusted ? `<dt>承認済み調整</dt><dd>${yen(b.adjusted)}</dd>` : ""}${b.pendingAdjust ? `<dt>確認待ちの差額</dt><dd class="orange">${yen(b.pendingAdjust)}</dd>` : ""}<dt class="gt">未入金残高</dt><dd class="gt orange">${yen(b.outstanding)}</dd><dt>支払期限</dt><dd>${inv.dueDate}${b.overdue ? `（${b.overdueDays}日超過）` : ""}</dd></dl>
  ${pend.map((a) => `<p class="pend">振込手数料 ${yen(a.amount)} が確認待ちです（${c.feeBearer === "US" ? "当方負担" : "先方負担"}の取引先）。<button class="btn sm" data-act="adj-ok" data-id="${inv.id}" data-a="${a.id}">承認</button> <button class="btn sm sec" data-act="adj-ng" data-id="${inv.id}" data-a="${a.id}">却下</button></p>`).join("")}</section>
  <section class="card"><h2>送付用の文章（LINE）</h2><textarea id="msg1" rows="9">${esc(buildMessage(DEFAULT_SEND_LINE, msgInv, COMPANY.companyName))}</textarea><button class="btn sm sec" data-act="copy" data-t="msg1">コピー</button></section>
  ${b.outstanding > 0 ? `<section class="card"><h2>入金確認のお願い（LINE）</h2><textarea id="msg2" rows="12">${esc(buildMessage(DEFAULT_REMIND_LINE, msgInv, COMPANY.companyName))}</textarea><button class="btn sm sec" data-act="copy" data-t="msg2">コピー</button></section>` : ""}` : `<section class="card"><h2>発行前の確認</h2><p>請求先：${esc(inv.billToName)}<br>税込請求額：<b>${yen(total)}</b><br>支払期限：${esc(inv.dueDate)}</p><p class="muted small">正式発行すると請求書番号が確定します。発行後は直接変更できません（本番アプリでは「修正して再発行」で第2版を作成）。</p></section>`}</div></div>`;
}

// ---------- 入金確認画面 ----------
function openPay(invId: number) {
  const inv = S.invoices.find((i) => i.id === invId)!;
  const b = bal(inv);
  const dlg = document.getElementById("dlg")!;
  dlg.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="入金の確認"><h2>入金の確認・登録</h2>
  <dl class="tl"><dt>取引先</dt><dd>${esc(inv.billToName)}</dd><dt>請求書番号</dt><dd>${esc(inv.number!)}</dd><dt>請求金額</dt><dd>${yen(b.billed)}</dd><dt>入金済み</dt><dd>${yen(b.paid)}</dd><dt>未入金残高</dt><dd class="orange">${yen(b.outstanding)}</dd></dl>
  <div class="g2"><label>入金日<input type="date" id="p-date" value="${TODAY}"></label><label>今回の入金額（実際に受け取った金額）<input id="p-amt" value="${b.outstanding}" inputmode="numeric"></label></div>
  <div id="p-diff"></div>
  <div class="row end"><button class="btn sec" data-act="close">やめる</button><button class="btn ok" data-act="pay-ok" data-id="${inv.id}">確認して入金を登録する</button></div></div>`;
  dlg.hidden = false;
  payDiff(inv);
}
function payDiff(inv: Invoice) {
  const b = bal(inv);
  const amt = Number((document.getElementById("p-amt") as HTMLInputElement).value.replace(/[^\d]/g, "")) || 0;
  const diff = b.outstanding - amt;
  const el = document.getElementById("p-diff")!;
  if (diff > 0) el.innerHTML = `<div class="pend"><b>未入金の差額 ${yen(diff)}</b>${diff >= 100 && diff <= 990 ? "（振込手数料が差し引かれた可能性があります）" : ""}<label class="rd"><input type="radio" name="fee" value="NONE" ${diff > 990 ? "checked" : ""}>一部入金として残す</label><label class="rd"><input type="radio" name="fee" value="PENDING" ${diff <= 990 ? "checked" : ""}>振込手数料として「確認待ち」で登録（承認するまで入金済みにしない）</label><label class="rd"><input type="radio" name="fee" value="APPROVED">振込手数料を当方負担として承認し、入金済みにする</label></div>`;
  else if (diff < 0) el.innerHTML = `<div class="pend">請求額を超える ${yen(-diff)} は「未充当残高（過入金）」として入金側に残ります。</div>`;
  else el.innerHTML = `<p class="green">全額入金：登録すると「入金済み」になります。</p>`;
}

// ---------- ルーティングとイベント ----------
const NAV: [string, string][] = [["home", "ホーム"], ["worklog", "日報入力"], ["worklogs", "日報一覧"], ["invoice-new", "請求書作成"], ["invoices", "請求書一覧"], ["payments", "入金管理"], ["bulk", "月末一括請求"], ["customers", "取引先管理"]];
function route() {
  const h = location.hash.replace("#", "") || "home";
  let html = "";
  editing = null;
  if (h === "home") html = viewHome();
  else if (h === "worklog") html = viewWorklog();
  else if (h === "worklogs") html = viewWorklogs();
  else if (h === "invoices") html = viewInvoices();
  else if (h === "payments") html = viewPayments();
  else if (h === "customers") html = viewCustomers();
  else if (h === "bulk") html = viewBulk();
  else if (h === "invoice-new") html = viewEditor(newInvoice());
  else if (h.startsWith("edit-")) { const inv = S.invoices.find((i) => i.id === Number(h.slice(5))); html = inv && inv.status === "DRAFT" ? viewEditor(JSON.parse(JSON.stringify(inv))) : viewHome(); }
  else if (h.startsWith("invoice-")) { const inv = S.invoices.find((i) => i.id === Number(h.slice(8))); html = inv ? viewInvoice(inv) : viewHome(); }
  else html = viewHome();
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === `#${h}`));
  app.innerHTML = html;
  if (editing) refreshEditor();
  if (h.startsWith("invoice-") && h !== "invoice-new") { const inv = S.invoices.find((i) => i.id === Number(h.slice(8))); if (inv) renderPreview(document.getElementById("pv"), inv); }
  wlSum();
  window.scrollTo(0, 0);
}
let toastT = 0;
function toast(msg: string) {
  const t = document.getElementById("toast")!;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = window.setTimeout(() => (t.hidden = true), 5000);
}
function go(h: string) { if (location.hash === `#${h}`) route(); else location.hash = h; }

document.addEventListener("input", (e) => {
  const el = e.target as HTMLElement;
  if (el.closest("#edf")) { readEditor(); refreshEditor(); }
  if (el.closest("#wlf")) wlSum();
  if (el.id === "p-amt") { const btn = document.querySelector<HTMLElement>('[data-act="pay-ok"]'); if (btn) payDiff(S.invoices.find((i) => i.id === Number(btn.dataset.id))!); }
});
document.addEventListener("change", (e) => {
  const el = e.target as HTMLElement;
  if (el.id === "wl-cid") { (document.getElementById("wl-price") as HTMLInputElement).value = String(cust(Number((el as HTMLSelectElement).value)).unitPrice); wlSum(); }
  if (el.closest("#edf")) { readEditor(); refreshEditor(); }
});
document.addEventListener("submit", (e) => {
  const f = e.target as HTMLFormElement;
  if (f.id !== "wlf") return;
  e.preventDefault();
  const fd = new FormData(f);
  let q: number;
  try { q = parseQuantity(String(fd.get("md") || "0")); } catch { toast("人工数を確認してください"); return; }
  const cid = Number(fd.get("cid"));
  const sname = String(fd.get("site") || "").trim();
  let s = S.sites.find((x) => x.name === sname && x.customerId === cid);
  if (!s && sname) { s = { id: id(), name: sname, customerId: cid }; S.sites.push(s); }
  S.logs.push({ id: id(), workDate: String(fd.get("date")), customerId: cid, siteId: s?.id ?? null, description: String(fd.get("desc") || ""), manDaysX1000: q, unitPrice: Number(fd.get("price")) || 0, transport: Number(fd.get("tr")) || 0, invoiceId: null });
  save();
  toast(`${fd.get("date")} の日報を登録しました（未請求）`);
  (document.getElementById("wl-tr") as HTMLInputElement).value = "";
});
document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act],[data-md]");
  if (!el) return;
  if (el.dataset.md) { (document.getElementById("wl-md") as HTMLInputElement).value = el.dataset.md; wlSum(); return; }
  const act = el.dataset.act!;
  const n = Number(el.dataset.i);
  const inv = el.dataset.id ? S.invoices.find((i) => i.id === Number(el.dataset.id)) : undefined;
  const reEdit = () => { const h = editing!; app.innerHTML = viewEditor(h); refreshEditor(); };
  switch (act) {
    case "add": readEditor(); editing!.items.push({ siteName: "", workDateText: "", description: "", quantity: "1", unit: "人工", unitPrice: cust(editing!.customerId).unitPrice, taxCategory: "T10", isDiscount: false }); reEdit(); break;
    case "add-disc": readEditor(); editing!.items.push({ siteName: "", workDateText: "", description: "値引き", quantity: "1", unit: "式", unitPrice: 1000, taxCategory: "T10", isDiscount: true }); reEdit(); break;
    case "add-tr": readEditor(); editing!.items.push({ siteName: "", workDateText: "", description: "交通費", quantity: "1", unit: "式", unitPrice: 1015, taxCategory: "T10", isDiscount: false }); reEdit(); break;
    case "del": readEditor(); editing!.items.splice(n, 1); reEdit(); break;
    case "dup": readEditor(); editing!.items.splice(n + 1, 0, { ...editing!.items[n] }); reEdit(); break;
    case "up": if (n > 0) { readEditor(); const a = editing!.items; [a[n - 1], a[n]] = [a[n], a[n - 1]]; reEdit(); } break;
    case "down": readEditor(); { const a = editing!.items; if (n < a.length - 1) { [a[n + 1], a[n]] = [a[n], a[n + 1]]; reEdit(); } } break;
    case "tab-form": document.querySelector(".edf")?.classList.remove("hid"); document.getElementById("pvw")?.classList.remove("show"); break;
    case "tab-prev": document.querySelector(".edf")?.classList.add("hid"); document.getElementById("pvw")?.classList.add("show"); refreshEditor(); break;
    case "save-draft":
    case "issue": {
      readEditor();
      const d = editing!;
      if (!d.items.length) { toast("明細を入れてください"); return; }
      if (itemsCalc(d.items).total <= 0) { toast("請求金額が0円以下です"); return; }
      if (!d.id) { d.id = id(); S.invoices.push(d); } else S.invoices[S.invoices.findIndex((i) => i.id === d.id)] = d;
      save();
      if (act === "issue") { location.hash = `invoice-${d.id}`; toast("内容を確認して「正式発行」を押してください"); } else toast("下書きを保存しました（番号は発行時に決まります）");
      break;
    }
    case "issue-id": if (inv && inv.status === "DRAFT" && confirm_(`${inv.billToName} ${yen(itemsCalc(inv.items).total)} を正式発行しますか？`)) { issue(inv); save(); toast(`発行しました：${inv.number}`); route(); } break;
    case "discard": if (inv) { S.invoices = S.invoices.filter((i) => i.id !== inv.id); save(); toast("下書きを破棄しました。日報は未請求に戻りました"); go("invoices"); } break;
    case "sent": if (inv) { inv.sendStatus = "SENT"; save(); toast("送付済みとして記録しました"); route(); } break;
    case "pay": if (inv) openPay(inv.id); break;
    case "close": document.getElementById("dlg")!.hidden = true; break;
    case "pay-ok": if (inv) {
      const amt = Number((document.getElementById("p-amt") as HTMLInputElement).value.replace(/[^\d]/g, "")) || 0;
      if (amt <= 0) { toast("入金額を入力してください"); return; }
      const diff = bal(inv).outstanding - amt;
      const mode = (document.querySelector<HTMLInputElement>('input[name="fee"]:checked')?.value) ?? "NONE";
      pay(inv.id, amt, (document.getElementById("p-date") as HTMLInputElement).value, diff > 0 ? diff : 0, diff > 0 ? mode : "NONE");
      save();
      document.getElementById("dlg")!.hidden = true;
      const b = bal(inv);
      toast(b.payStatus === "PAID" ? `入金を登録しました：${inv.number} は入金済みです` : `入金を登録しました：未入金残高 ${yen(b.outstanding)}${b.pendingAdjust ? "（差額は確認待ち）" : ""}`);
      route();
    } break;
    case "adj-ok":
    case "adj-ng": if (inv) { const a = inv.adjustments.find((x) => x.id === Number(el.dataset.a)); if (a) a.status = act === "adj-ok" ? "APPROVED" : "REJECTED"; save(); toast(act === "adj-ok" ? "承認しました" : "却下しました（差額は未入金のまま）"); route(); } break;
    case "from-logs": {
      const cid = Number(el.dataset.cid);
      const ids = S.logs.filter((w) => w.customerId === cid && !w.invoiceId && !S.invoices.some((i) => i.status === "DRAFT" && i.workLogIds.includes(w.id))).map((w) => w.id);
      const d = draftFromLogs(cid, ids, TODAY); S.invoices.push(d); save(); toast("日報から下書きを作りました"); location.hash = `edit-${d.id}`; break;
    }
    case "bulk-create": {
      const cids = [...document.querySelectorAll<HTMLInputElement>(".bk:checked")].map((x) => Number(x.value));
      const [y, m] = parts(TODAY);
      let c = 0;
      for (const cid of cids) {
        const cu = cust(cid);
        const end = cu.closingDay >= 31 ? monthEnd(y, m) : ymd(y, m, cu.closingDay);
        const ids = S.logs.filter((w) => w.customerId === cid && !w.invoiceId && w.workDate <= end && !S.invoices.some((i) => i.status === "DRAFT" && i.workLogIds.includes(w.id))).map((w) => w.id);
        if (ids.length) { S.invoices.push(draftFromLogs(cid, ids, monthEnd(y, m))); c++; }
      }
      save(); toast(`${c}件の下書きを作成しました。内容を確認してから発行してください`); go("invoices"); break;
    }
    case "copy": { const t = document.getElementById(el.dataset.t!) as HTMLTextAreaElement; navigator.clipboard?.writeText(t.value).then(() => toast("コピーしました"), () => { t.select(); toast("文章を選択しました。コピーしてください"); }); break; }
    case "reset": if (confirm_("体験版のデータを最初の状態に戻しますか？")) { seed(); save(); toast("最初の状態に戻しました"); go("home"); } break;
  }
});
// 確認はページ内のダイアログで行う（ブラウザの confirm は使えない環境があるため）
let pendingConfirm: (() => void) | null = null;
function confirm_(msg: string): boolean {
  const dlg = document.getElementById("dlg")!;
  if (pendingConfirm) { pendingConfirm = null; return true; }
  dlg.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="確認"><h2>確認</h2><p>${esc(msg)}</p><div class="row end"><button class="btn sec" data-act="close">やめる</button><button class="btn" id="cf-ok">実行する</button></div></div>`;
  dlg.hidden = false;
  const last = (window as unknown as { __lastClick?: HTMLElement }).__lastClick;
  document.getElementById("cf-ok")!.onclick = () => { dlg.hidden = true; pendingConfirm = () => {}; last?.click(); };
  return false;
}
document.addEventListener("click", (e) => { const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]"); if (el && el.id !== "cf-ok") (window as unknown as { __lastClick?: HTMLElement }).__lastClick = el; }, true);

window.addEventListener("hashchange", route);
window.addEventListener("resize", () => { if (editing) refreshEditor(); });
S = load() ?? seed();
if (!load()) save();
document.getElementById("nav")!.innerHTML = NAV.map(([h, l]) => `<a href="#${h}">${l}</a>`).join("") + `<button class="reset" data-act="reset">体験データを初期化</button>`;
route();
void jpDate;
