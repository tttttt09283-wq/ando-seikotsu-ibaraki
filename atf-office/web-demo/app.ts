// ATF OFFICE 体験版（URLで触れるデモ）
// 本番と同じ「シートの値の検証」「人件費・売上・PL・税の計算」「請求書レイアウト」のプログラム（src/lib）を使う。
// データは見ている人のブラウザ内だけ（localStorage）。Google やサーバーへは何も送らない。
import { parseReportRow, parseExpenseRow, hashContent, splitTax, type Masters } from "../src/lib/sheets/parse";
import { REPORT_COLS, EXPENSE_COLS } from "../src/lib/sheets/layout";
import { calcPayroll, mandayRevenue, x100, fromX100, type Rate, type EmploymentType } from "../src/lib/calc/labor";
import { makePL, pct, type PL } from "../src/lib/calc/pl";
import { calcInvoice } from "../src/lib/calc/money";
import { calcDueDate, monthEnd, todayJST } from "../src/lib/calc/dates";
import { renderInvoiceBody, INVOICE_CSS, esc } from "../src/lib/invoice-html";

// ---------- データ ----------
type Emp = { id: string; name: string; type: EmploymentType; rate: Rate };
type Proj = { id: string; label: string; client: string; type: "manday" | "lump"; bill: number; ot: number; contract: number };
type Cat = { id: string; name: string; kind: "project_cost" | "sga"; cost: string | null };
type Report = { id: string; sheetId: string; work_date: string; employee_id: string; project_id: string; man_days: string; overtime_hours: string; description: string; notes: string; status: "pending" | "approved" | "returned"; invoiceId: string | null };
type Expense = { id: string; sheetId: string; used_on: string; employee_id: string | null; project_id: string | null; category_id: string; classification: string; payee: string; amount_incl: number; amount_excl: number; payment_method: string; status: "pending" | "approved" | "rejected"; reimbursed: boolean };
type Rec = { entityId: string; hash: string; state: "active" | "missing" | "conflict" };
type Conflict = { id: string; kind: "approved_changed" | "locked_changed" | "deleted" | "duplicate_id"; tab: "report" | "expense"; sheetId: string; entityId: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string };
type SyncError = { tab: string; row: number; reason: string; fix: string };
type Log = { at: string; kind: string; status: string; msg: string };
type Inv = { id: string; number: string | null; client: string; month: string; issue: string; due: string; status: "draft" | "issued"; items: { description: string; quantity: string; unit: string; unitPrice: number; amount: number }[]; subtotal: number; tax: number; total: number; reportIds: string[]; paid: number };
type State = { v: 2; sheet: { reports: string[][]; expenses: string[][]; master: string[][] }; recs: Record<string, Rec>; reports: Report[]; expenses: Expense[]; conflicts: Conflict[]; errors: SyncError[]; logs: Log[]; invoices: Inv[]; seq: number; closed: string[]; payrollMonth: string | null };

const KEY = "atf-office-demo-v2";
const MONTH = "2026-11";
const CLIENTS = ["見本設備（デモ）", "サンプル建設（デモ）"];
const EMPS: Emp[] = [
  { id: "e1", name: "山田 太郎", type: "manday", rate: R({ manday_rate: 15000, overtime_rate: 2000 }) },
  { id: "e2", name: "佐藤 次郎", type: "daily", rate: R({ daily_wage: 14000, overtime_rate: 1800 }) },
  { id: "e3", name: "鈴木 花子", type: "monthly", rate: R({ monthly_salary: 300000, overtime_rate: 2000 }) },
  { id: "e4", name: "田中 外注", type: "outsource", rate: R({ outsource_rate: 20000 }) },
];
const PROJS: Proj[] = [
  { id: "p1", label: "松原現場", client: CLIENTS[0], type: "manday", bill: 18000, ot: 2500, contract: 0 },
  { id: "p2", label: "摂津現場", client: CLIENTS[0], type: "manday", bill: 18000, ot: 2500, contract: 0 },
  { id: "p3", label: "明石5号地", client: CLIENTS[1], type: "manday", bill: 20000, ot: 3000, contract: 0 },
];
const CATS: Cat[] = [
  { id: "c1", name: "材料費", kind: "project_cost", cost: "material" }, { id: "c2", name: "高速代", kind: "project_cost", cost: "highway" },
  { id: "c3", name: "駐車場代", kind: "project_cost", cost: "parking" }, { id: "c4", name: "外注費", kind: "project_cost", cost: "outsource" },
  { id: "c5", name: "燃料費", kind: "sga", cost: null }, { id: "c6", name: "消耗品費", kind: "sga", cost: null }, { id: "c7", name: "通信費", kind: "sga", cost: null },
];
const TRADES = ["配管", "空調", "電気"];
const COMPANY = { name: "ATFサービス", postal: "000-0000", address: "（デモ）大阪府どこか市1-2-3", phone: "00-0000-0000", regNo: "", bank: "金融機関名：デモ銀行　支店名：見本支店　口座種別：普通　口座番号：0000000", bankHolder: "ﾃﾞﾓ" };
function R(o: Partial<Rate>): Rate { return { effective_from: "2026-11-01", monthly_salary: null, daily_wage: null, manday_rate: null, overtime_rate: null, outsource_rate: null, ...o }; }

let S: State;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const now = () => new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
const yen = (n: number) => `${n < 0 ? "-" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
const emp = (id: string | null) => EMPS.find((e) => e.id === id);
const proj = (id: string | null) => PROJS.find((p) => p.id === id);
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 保存できなくても動く */ } }
function load(): State | null { try { const r = localStorage.getItem(KEY); const s = r ? JSON.parse(r) : null; return s?.v === 2 ? s : null; } catch { return null; } }

function seed(): State {
  const rep = (d: string, n: string, site: string, md: string, ot = "", desc = "配管工事", id = uid()) => [d, n, site, "配管", md, ot, desc, "", id, `${d} 18:00`, `${d} 18:00`];
  const reports: string[][] = [[...REPORT_COLS]];
  for (const day of [2, 4, 6, 9, 11, 13, 16, 18, 20]) {
    const d = `2026/11/${String(day).padStart(2, "0")}`;
    reports.push(rep(d, "山田 太郎", "松原現場", "1", day === 4 ? "2" : ""));
    if (day % 4 === 0) reports.push(rep(d, "佐藤 次郎", "松原現場", "1"));
    if (day > 10) reports.push(rep(d, "鈴木 花子", "摂津現場", day === 18 ? "0.5" : "1"));
    if (day === 13 || day === 20) reports.push(rep(d, "田中 外注", "明石5号地", "1", "", "空調設置"));
  }
  reports.push(["2026/11/24", "山田 太郎", "摂津現場", "配管", "1", "", "IDなしの行（同期で自動付与）", "", "", "", ""]);
  reports.push(["2026/11/25", "知らない人", "松原現場", "配管", "1", "", "", "", uid(), "", ""]);
  reports.push(["2026/11/25", "佐藤 次郎", "松原現場", "配管", "5", "", "人工数の入力ミス", "", uid(), "", ""]);
  const expenses: string[][] = [[...EXPENSE_COLS],
    ["2026/11/04", "山田 太郎", "松原現場", "高速代", "NEXCO", "1,015", "スタッフ立替", "", "", uid(), "", ""],
    ["2026/11/09", "佐藤 次郎", "松原現場", "材料費", "ホームセンター", "22,000", "会社カード", "", "", uid(), "", ""],
    ["2026/11/12", "山田 太郎", "", "燃料費", "ガソリンスタンド", "5,500", "スタッフ立替", "", "", uid(), "", ""]];
  return { v: 2, sheet: { reports, expenses, master: [] }, recs: {}, reports: [], expenses: [], conflicts: [], errors: [], logs: [], invoices: [], seq: 0, closed: [], payrollMonth: null };
}

// ---------- 同期（本番の同期エンジンと同じ考え方） ----------
const masters = (): Masters => ({
  employees: new Map(EMPS.map((e) => [e.name, e.id])), projects: new Map(PROJS.map((p) => [p.label, p.id])),
  trades: new Map(TRADES.map((t) => [t, t])), categories: new Map(CATS.map((c) => [c.name, { id: c.id, kind: c.kind }])),
});
const isClosed = (d: string) => S.closed.includes(d.slice(0, 7));
function lockOf(tab: "report" | "expense", id: string, newDate?: string): string | null {
  if (tab === "report") {
    const r = S.reports.find((x) => x.id === id)!;
    if (isClosed(r.work_date) || (newDate && isClosed(newDate))) return "closed";
    if (r.invoiceId && S.invoices.find((i) => i.id === r.invoiceId)?.status === "issued") return "billed";
    return r.status === "approved" ? "approved" : null;
  }
  const e = S.expenses.find((x) => x.id === id)!;
  if (isClosed(e.used_on)) return "closed";
  if (e.reimbursed) return "reimbursed";
  return e.status === "approved" ? "approved" : null;
}
function snapshot(tab: "report" | "expense", id: string): Record<string, unknown> {
  if (tab === "report") { const r = S.reports.find((x) => x.id === id)!; return { work_date: r.work_date, employee_id: r.employee_id, project_id: r.project_id, man_days: r.man_days, overtime_hours: r.overtime_hours, description: r.description, notes: r.notes }; }
  const e = S.expenses.find((x) => x.id === id)!; return { used_on: e.used_on, employee_id: e.employee_id, project_id: e.project_id, category_id: e.category_id, payee: e.payee, amount_incl: e.amount_incl, payment_method: e.payment_method };
}
function openConflict(c: Omit<Conflict, "id" | "at">) {
  const ex = S.conflicts.find((x) => x.kind === c.kind && x.sheetId === c.sheetId);
  if (ex) { ex.after = c.after; ex.at = now(); return; }
  S.conflicts.push({ ...c, id: uid(), at: now() });
}

function runSync(kind = "手動") {
  const res = { n: 0, u: 0, same: 0, err: 0, conf: 0, miss: 0, ids: 0 };
  S.errors = [];
  const m = masters();
  for (const tab of ["report", "expense"] as const) {
    const grid = tab === "report" ? S.sheet.reports : S.sheet.expenses;
    const idCol = tab === "report" ? 8 : 9;
    const tabName = tab === "report" ? "作業日報" : "経費入力";
    const seen = new Set<string>();
    for (let i = 1; i < grid.length; i++) {
      const row = grid[i];
      const user = row.slice(0, idCol);
      if (user.every((c) => !String(c).trim())) continue;
      if (!row[idCol]) { row[idCol] = uid(); row[idCol + 1] = row[idCol + 1] || now(); row[idCol + 2] = now(); res.ids++; }
      const sid = row[idCol];
      if (seen.has(sid)) { res.err++; S.errors.push({ tab: tabName, row: i + 1, reason: "レコードIDが他の行と重複しています（行をコピーした可能性）", fix: "コピーした行のレコードID欄を空にしてください" }); openConflict({ kind: "duplicate_id", tab, sheetId: sid, entityId: null, before: null, after: { row: i + 1 } }); continue; }
      seen.add(sid);
      const parsed = tab === "report" ? parseReportRow(user, m) : parseExpenseRow(user, m);
      if (!parsed.data) { res.err++; for (const e of parsed.errors) S.errors.push({ tab: tabName, row: i + 1, reason: e.reason, fix: e.fix }); continue; }
      const d = parsed.data as unknown as Record<string, unknown>;
      const hash = hashContent(d);
      const key = `${tab}:${sid}`;
      const rec = S.recs[key];
      if (!rec) {
        const id = uid();
        if (tab === "report") S.reports.push({ id, sheetId: sid, work_date: String(d.work_date), employee_id: String(d.employee_id), project_id: String(d.project_id), man_days: String(d.man_days), overtime_hours: String(d.overtime_hours), description: String(d.description), notes: String(d.notes), status: "pending", invoiceId: null });
        else { const t = splitTax(Number(d.amount_incl)); S.expenses.push({ id, sheetId: sid, used_on: String(d.used_on), employee_id: (d.employee_id as string) ?? null, project_id: (d.project_id as string) ?? null, category_id: String(d.category_id), classification: String(d.classification), payee: String(d.payee), amount_incl: Number(d.amount_incl), amount_excl: t.excl, payment_method: String(d.payment_method), status: "pending", reimbursed: false }); }
        S.recs[key] = { entityId: id, hash, state: "active" };
        res.n++;
        continue;
      }
      if (rec.hash === hash) { if (rec.state === "missing") rec.state = "active"; res.same++; continue; }
      const date = String(d.work_date ?? d.used_on);
      const lock = lockOf(tab, rec.entityId, date);
      if (lock) { openConflict({ kind: lock === "approved" ? "approved_changed" : "locked_changed", tab, sheetId: sid, entityId: rec.entityId, before: snapshot(tab, rec.entityId), after: { ...d, _hash: hash } }); rec.state = "conflict"; res.conf++; continue; }
      applyData(tab, rec.entityId, d);
      rec.hash = hash; rec.state = "active"; res.u++;
    }
    for (const [key, rec] of Object.entries(S.recs)) {
      if (!key.startsWith(tab + ":") || rec.state === "missing" || seen.has(key.split(":")[1])) continue;
      rec.state = "missing";
      openConflict({ kind: "deleted", tab, sheetId: key.split(":")[1], entityId: rec.entityId, before: snapshot(tab, rec.entityId), after: null });
      res.miss++;
    }
  }
  const msg = `新規 ${res.n}件・更新 ${res.u}件・変更なし ${res.same}件・エラー ${res.err}件・確認が必要 ${res.conf + res.miss}件${res.ids ? `（IDのない ${res.ids}行にIDを付けてシートに書き戻し）` : ""}`;
  S.logs.unshift({ at: now(), kind, status: res.err || res.conf || res.miss ? "一部エラー" : "成功", msg });
  save();
  return msg;
}
function applyData(tab: "report" | "expense", id: string, d: Record<string, unknown>) {
  if (tab === "report") { const r = S.reports.find((x) => x.id === id)!; Object.assign(r, { work_date: d.work_date, employee_id: d.employee_id, project_id: d.project_id, man_days: d.man_days, overtime_hours: d.overtime_hours, description: d.description, notes: d.notes }); if (r.status === "returned") r.status = "pending"; }
  else { const e = S.expenses.find((x) => x.id === id)!; const t = splitTax(Number(d.amount_incl)); Object.assign(e, { used_on: d.used_on, employee_id: d.employee_id ?? null, project_id: d.project_id ?? null, category_id: d.category_id, classification: d.classification, payee: d.payee, amount_incl: Number(d.amount_incl), amount_excl: t.excl, payment_method: d.payment_method }); }
}
function pushMasters() {
  const n = Math.max(EMPS.length, PROJS.length, CATS.length);
  S.sheet.master = [["スタッフ名", "現場名", "工種", "経費科目"], ...Array.from({ length: n }, (_, i) => [EMPS[i]?.name ?? "", PROJS[i]?.label ?? "", TRADES[i] ?? "", CATS[i]?.name ?? ""])];
  S.logs.unshift({ at: now(), kind: "本部→現場", status: "成功", msg: `補助マスタを反映：スタッフ${EMPS.length}名・現場${PROJS.length}件（給与・単価は書き込みません）` });
  save();
}

// ---------- 業務計算 ----------
const inMonth = (d: string, ym = MONTH) => d.slice(0, 7) === ym;
function payroll(ym = MONTH) {
  const end = monthEnd(Number(ym.slice(0, 4)), Number(ym.slice(5)));
  return EMPS.map((e) => {
    const rows = S.reports.filter((r) => r.employee_id === e.id && r.status === "approved" && inMonth(r.work_date, ym)).map((r) => ({ work_date: r.work_date, project_id: r.project_id, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) }));
    const c = calcPayroll(e.type, [e.rate], rows, end);
    return { e, c, total: c.base + c.overtime };
  });
}
function monthlyPL(ym = MONTH): PL {
  const sales = S.invoices.filter((i) => i.status === "issued" && i.month === ym).reduce((s, i) => s + i.subtotal, 0);
  const pr = S.payrollMonth === ym ? payroll(ym) : [];
  let labor = 0, outsource = 0, hq = 0;
  for (const p of pr) for (const [k, v] of p.c.allocations) { if (k === null) hq += v; else if (p.e.type === "outsource") outsource += v; else labor += v; }
  const ex = S.expenses.filter((x) => x.status === "approved" && inMonth(x.used_on, ym));
  const by = (t: string[]) => ex.filter((x) => x.classification === "project_cost" && t.includes(CATS.find((c) => c.id === x.category_id)?.cost ?? "")).reduce((s, x) => s + x.amount_excl, 0);
  return makePL({ sales, labor, outsource: outsource + by(["outsource"]), material: by(["material"]), transport: by(["highway", "parking", "transport"]), tools: by(["tools"]), otherDirect: by(["other_direct"]), sga: ex.filter((x) => x.classification === "sga").reduce((s, x) => s + x.amount_excl, 0) + hq });
}
function billable(client: string, ym = MONTH) {
  return S.reports.filter((r) => r.status === "approved" && !r.invoiceId && inMonth(r.work_date, ym) && proj(r.project_id)?.client === client);
}
function draftInvoice(client: string) {
  const reps = billable(client);
  if (!reps.length) return "請求できる明細がありません（承認済みで未請求の日報がありません）";
  const items: Inv["items"] = [];
  for (const p of PROJS.filter((x) => x.client === client)) {
    const rows = reps.filter((r) => r.project_id === p.id);
    if (!rows.length) continue;
    const rev = mandayRevenue(rows.map((r) => ({ work_date: r.work_date, project_id: p.id, man_days_x100: x100(r.man_days), overtime_x100: x100(r.overtime_hours) })), [{ effective_from: "2026-11-01", bill_manday_rate: p.bill, bill_overtime_rate: p.ot }]);
    for (const l of rev.lines) items.push({ description: `${p.label} ${l.kind === "manday" ? "人工" : "残業"}`, quantity: fromX100(l.qty_x100), unit: l.kind === "manday" ? "人工" : "時間", unitPrice: l.unit, amount: l.amount });
  }
  const t = calcInvoice(items.map((i) => ({ quantityX1000: 1000, unitPrice: i.amount, taxCategory: "T10" })));
  const issue = monthEnd(2026, 11);
  const inv: Inv = { id: uid(), number: null, client, month: MONTH, issue, due: calcDueDate(issue, { closingDay: 31, payMonths: 1, payDay: 31 }), status: "draft", items, subtotal: t.subtotal, tax: t.taxTotal, total: t.total, reportIds: reps.map((r) => r.id), paid: 0 };
  for (const r of reps) r.invoiceId = inv.id;
  S.invoices.push(inv);
  save();
  return inv.id;
}

// ---------- 画面 ----------
const app = document.getElementById("app")!;
const badge = (t: string, tone: string) => `<span class="bd ${tone}">${esc(t)}</span>`;
const stat = (l: string, v: string, sub = "", tone = "", href = "") => `<${href ? `a href="${href}"` : "div"} class="st"><div class="sl">${esc(l)}</div><div class="sv ${tone}">${esc(v)}</div>${sub ? `<div class="ss">${esc(sub)}</div>` : ""}</${href ? "a" : "div"}>`;
const num = (s: string | number) => Number(s).toLocaleString("ja-JP", { maximumFractionDigits: 2 });
const RS: Record<string, [string, string]> = { pending: ["未確認", "orange"], approved: ["承認済", "green"], returned: ["差し戻し", "red"], rejected: ["却下", "gray"] };

function viewHome() {
  const pl = monthlyPL();
  const md = S.reports.filter((r) => r.status === "approved" && inMonth(r.work_date)).reduce((s, r) => s + Number(r.man_days), 0);
  const ar = S.invoices.filter((i) => i.status === "issued").reduce((s, i) => s + i.total - i.paid, 0);
  const todo = [
    [S.conflicts.length, "承認済データの変更など、確認が必要な変更", "conflicts", "red"],
    [S.errors.length, "同期エラー（現場シートの入力ミス）", "sync", "red"],
    [S.reports.filter((r) => r.status === "pending").length, "未確認の日報", "reports", "orange"],
    [S.expenses.filter((e) => e.status === "pending").length, "未承認の経費", "expenses", "orange"],
    [S.expenses.filter((e) => e.status === "approved" && e.payment_method === "staff_advance" && !e.reimbursed).length, "未精算の立替金", "expenses", "orange"],
    [CLIENTS.filter((c) => billable(c).length).length, "未発行の請求（請求できる日報）", "invoices", "orange"],
  ].filter((t) => (t[0] as number) > 0) as [number, string, string, string][];
  return `<h1>ホーム</h1><p class="lead">2026年11月の経営状況（経営管理用の数字。正式な会計帳簿ではありません）</p>
  ${!S.logs.length ? `<div class="hint">はじめに：左のメニュー「現場シート（体験用）」で現場スタッフの入力を見てから、「スプレッドシート連携」の <b>今すぐ更新</b> を押してください。</div>` : ""}
  <section class="card"><h2>次に対応すること</h2>${todo.length ? `<div class="todo">${todo.map(([n, l, h, t]) => `<a href="#${h}" class="td ${t}"><span>${esc(l)}</span><b>${n}件 →</b></a>`).join("")}</div>` : `<p class="green big">対応が必要な業務はありません。</p>`}</section>
  <div class="stats">${stat("今月の売上（確定）", yen(pl.sales), "請求書を確定すると計上", "", "#invoices")}${stat("現場原価", yen(pl.projectCost), "", "", "#pl")}${stat("販管費", yen(pl.sga), "", "", "#pl")}${stat("粗利益", yen(pl.grossProfit), `粗利益率 ${pct(pl.grossMargin)}`, pl.grossProfit < 0 ? "red" : "green")}${stat("営業利益", yen(pl.operatingProfit), `営業利益率 ${pct(pl.operatingMargin)}`, pl.operatingProfit < 0 ? "red" : "green", "#pl")}${stat("総人工数（承認済）", `${num(md)} 人工`, "", "", "#reports")}${stat("未入金額", yen(ar), "", "orange", "#payments")}${stat("稼働中の現場", `${PROJS.length} 件`)}</div>`;
}

function viewSheet() {
  const tab = sheetTab;
  const grid = tab === "reports" ? S.sheet.reports : tab === "expenses" ? S.sheet.expenses : S.sheet.master;
  const nUser = tab === "reports" ? 8 : tab === "expenses" ? 9 : 99;
  const showHidden = hiddenCols;
  const head = grid[0] ?? [];
  const cols = head.map((_, j) => j).filter((j) => showHidden || j < nUser);
  const lists: Record<number, string[]> = tab === "reports" ? { 1: EMPS.map((e) => e.name), 2: PROJS.map((p) => p.label), 3: TRADES, 4: ["0.5", "1", "1.5", "2"] } : tab === "expenses" ? { 1: EMPS.map((e) => e.name), 2: ["", ...PROJS.map((p) => p.label)], 3: CATS.map((c) => c.name), 6: ["会社現金", "会社カード", "銀行振込", "スタッフ立替", "その他"] } : {};
  return `<h1>現場シート（体験用）</h1><p class="lead">現場スタッフが入力する Google スプレッドシート「ATF FIELD 現場管理」のつもりで、自由に書き換えてください。変更したら「スプレッドシート連携」で <b>今すぐ更新</b> を押すと本部に取り込まれます。</p>
  <div class="tabs2">${[["reports", "作業日報"], ["expenses", "経費入力"], ["master", "補助マスタ"]].map(([k, l]) => `<button class="tab ${k === tab ? "on" : ""}" data-act="stab" data-k="${k}">${l}</button>`).join("")}
  ${tab !== "master" ? `<label class="chkl"><input type="checkbox" data-act="hidden" ${showHidden ? "checked" : ""}> 非表示の列（レコードID・作成日時・更新日時）も見る</label>` : ""}</div>
  <div class="sheetwrap"><table class="sheet"><thead><tr><th class="rn"></th>${cols.map((j) => `<th class="${j >= nUser ? "auto" : ""}">${esc(head[j])}</th>`).join("")}${tab !== "master" ? "<th></th>" : ""}</tr></thead><tbody>
  ${grid.slice(1).map((row, i) => `<tr><td class="rn">${i + 2}</td>${cols.map((j) => j >= nUser ? `<td class="auto mono">${esc(row[j] ?? "")}</td>` : lists[j] ? `<td class="in"><select data-cell="${i + 1},${j}" aria-label="${esc(head[j])} ${i + 2}行目">${[...new Set(["", ...lists[j], row[j] ?? ""])].map((o) => `<option ${o === (row[j] ?? "") ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></td>` : `<td class="in"><input data-cell="${i + 1},${j}" value="${esc(row[j] ?? "")}" aria-label="${esc(head[j])} ${i + 2}行目"></td>`).join("")}${tab !== "master" ? `<td><button class="x" data-act="delrow" data-i="${i + 1}" title="この行を削除" aria-label="${i + 2}行目を削除">✕</button></td>` : ""}</tr>`).join("")}
  </tbody></table></div>
  ${tab !== "master" ? `<div class="row"><button class="btn sec" data-act="addrow">＋ 行を追加（今日の日付）</button><button class="btn sec" data-act="copyrow">最後の行をコピーして貼り付け（ID重複のテスト）</button><button class="btn" data-act="gosync">入力したら → 本部で取り込む</button></div>` : `<p class="muted">補助マスタは本部システムが書き込みます（プルダウンの選択肢）。給与・単価・売上は書き込みません。</p>`}
  <p class="muted small">黄色：入力欄　灰色：自動（本番ではレコードIDは入力時に Apps Script が自動で付けます。IDのない行は同期のときに本部が付けて書き戻します）。</p>`;
}

function viewSync() {
  return `<h1>スプレッドシート連携</h1><p class="lead">現場シートから日報・経費を取り込みます（本番は5分ごとに自動。体験版は手動）。</p>
  <div class="row"><button class="btn big" data-act="sync">今すぐ更新</button><button class="btn big sec" data-act="push">スタッフ・現場一覧を現場シートに反映</button></div>
  <div class="stats">${stat("接続状態", "接続OK（体験用）", "", "green")}${stat("最終同期", S.logs.find((l) => l.kind !== "本部→現場")?.at ?? "まだ")}${stat("エラー", `${S.errors.length}件`, "", S.errors.length ? "red" : "", "#sync")}${stat("確認が必要な変更", `${S.conflicts.length}件`, "", S.conflicts.length ? "red" : "", "#conflicts")}</div>
  <section class="card"><h2>エラーになった行（取り込んでいません。正常な行は取り込み済み）</h2>${S.errors.length ? `<div class="tw"><table><thead><tr><th>タブ</th><th>行</th><th>理由</th><th>直し方</th></tr></thead><tbody>${S.errors.map((e) => `<tr><td>${esc(e.tab)}</td><td>${e.row}行目</td><td class="red b">${esc(e.reason)}</td><td>${esc(e.fix)}</td></tr>`).join("")}</tbody></table></div><p class="muted small">「現場シート（体験用）」で直してから、もう一度「今すぐ更新」を押すと取り込まれます。</p>` : `<p class="green">エラーはありません。</p>`}</section>
  <section class="card"><h2>同期の履歴</h2>${S.logs.length ? `<div class="tw"><table><thead><tr><th>日時</th><th>種類</th><th>結果</th><th>内容</th></tr></thead><tbody>${S.logs.slice(0, 20).map((l) => `<tr><td>${esc(l.at)}</td><td>${esc(l.kind)}</td><td>${badge(l.status, l.status === "成功" ? "green" : "orange")}</td><td>${esc(l.msg)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">まだ同期していません。</p>`}</section>`;
}

const LBL: Record<string, string> = { work_date: "作業日", used_on: "利用日", employee_id: "氏名", project_id: "現場", man_days: "人工数", overtime_hours: "残業時間", description: "作業内容", notes: "備考", category_id: "経費科目", payee: "支払先", amount_incl: "金額", payment_method: "支払方法" };
const show = (k: string, v: unknown) => (k === "employee_id" ? emp(v as string)?.name : k === "project_id" ? proj(v as string)?.label : k === "category_id" ? CATS.find((c) => c.id === v)?.name : String(v ?? "")) ?? "";
const CK: Record<string, string> = { approved_changed: "承認済みのデータが現場シートで変更されました", locked_changed: "締め済み・請求済みのデータが現場シートで変更されました", deleted: "現場シートから行が削除されました", duplicate_id: "現場シートでレコードIDが重複しています（行のコピー）" };
function viewConflicts() {
  if (!S.conflicts.length) return `<h1>確認が必要な変更</h1><div class="card"><p class="green big">確認が必要な変更はありません。</p><p class="muted">試すには：日報を承認してから、現場シートでその行の人工数を変えて「今すぐ更新」を押してください。</p></div>`;
  return `<h1>確認が必要な変更</h1><p class="lead">承認済み・締め済みなどのデータは自動で上書きしません。変更前と変更後を見比べて選んでください。</p>
  ${S.conflicts.map((c) => { const b = c.before ?? {}; const a = c.after ?? {}; const keys = Object.keys(LBL).filter((k) => k in b || k in a); const diff = keys.filter((k) => String(b[k] ?? "") !== String(a[k] ?? ""));
    return `<section class="card"><h2>${badge(c.tab === "report" ? "日報" : "経費", "red")} ${CK[c.kind]}</h2><p class="muted small">検出：${esc(c.at)}</p>
    ${c.kind === "duplicate_id" ? `<p>現場シートの ${(a as { row?: number }).row} 行目が他の行と同じIDです。コピーした行のレコードID欄を空にしてもらいます。</p>` : `<div class="tw"><table><thead><tr><th>項目</th><th>本部の今の内容</th><th>${c.kind === "deleted" ? "現場シート" : "現場シートの新しい内容"}</th></tr></thead><tbody>${(c.kind === "deleted" ? keys : diff).map((k) => `<tr class="${diff.includes(k) ? "hl" : ""}"><td class="b">${LBL[k]}</td><td>${esc(show(k, b[k]))}</td><td class="red b">${c.kind === "deleted" ? "（削除）" : esc(show(k, a[k]))}</td></tr>`).join("")}</tbody></table></div>`}
    <div class="row">${c.kind === "duplicate_id" ? `<button class="btn sec" data-act="cf" data-id="${c.id}" data-d="reject">対応済みにする</button>` : `<button class="btn" data-act="cf" data-id="${c.id}" data-d="accept">${c.kind === "deleted" ? "本部のデータも削除する" : "現場の内容を採用する"}</button><button class="btn sec" data-act="cf" data-id="${c.id}" data-d="reject">本部の内容を残す</button>`}</div></section>`; }).join("")}`;
}

function viewReports() {
  const rows = [...S.reports].sort((a, b) => b.work_date.localeCompare(a.work_date));
  const staff = EMPS.map((e) => { const rs = S.reports.filter((r) => r.employee_id === e.id && r.status === "approved"); return { n: e.name, days: new Set(rs.map((r) => r.work_date)).size, md: rs.reduce((s, r) => s + Number(r.man_days), 0), ot: rs.reduce((s, r) => s + Number(r.overtime_hours), 0) }; });
  return `<h1>日報・人工</h1><p class="lead">取り込んだ日報を確認・承認します。承認した日報が人件費・売上・請求書に使われます。</p>
  ${!rows.length ? `<div class="card muted">日報がありません。「スプレッドシート連携」で「今すぐ更新」を押してください。</div>` : `
  <div class="row"><button class="btn ok" data-act="approveSel">選んだ日報をまとめて承認</button><span class="muted">または 1件ずつ承認・差し戻し</span></div>
  <div class="tw"><table><thead><tr><th><input type="checkbox" data-act="allchk" aria-label="未承認をすべて選ぶ"></th><th>作業日</th><th>氏名</th><th>現場</th><th class="n">人工</th><th class="n">残業</th><th>作業内容</th><th>状態</th><th>操作</th></tr></thead><tbody>
  ${rows.map((r) => `<tr class="${r.status === "pending" ? "pend" : ""}"><td>${r.status !== "approved" ? `<input type="checkbox" class="rchk" value="${r.id}" aria-label="${r.work_date}">` : ""}</td><td>${r.work_date}</td><td>${esc(emp(r.employee_id)?.name ?? "")}</td><td>${esc(proj(r.project_id)?.label ?? "")}</td><td class="n">${num(r.man_days)}</td><td class="n">${Number(r.overtime_hours) ? num(r.overtime_hours) : ""}</td><td>${esc(r.description)}</td><td>${badge(RS[r.status][0], RS[r.status][1])}${r.invoiceId ? badge("請求済", "blue") : ""}</td><td class="nw">${r.status !== "approved" ? `<button class="btn sm ok" data-act="approve1" data-id="${r.id}">承認</button>` : ""}${r.status !== "returned" && !r.invoiceId ? ` <button class="btn sm sec" data-act="return1" data-id="${r.id}">差し戻し</button>` : ""}</td></tr>`).join("")}
  </tbody></table></div>`}
  <section class="card"><h2>スタッフ別（承認済）</h2><div class="tw"><table><thead><tr><th>スタッフ</th><th class="n">出勤日数</th><th class="n">人工</th><th class="n">残業</th></tr></thead><tbody>${staff.map((s) => `<tr><td>${esc(s.n)}</td><td class="n">${s.days}</td><td class="n">${num(s.md)}</td><td class="n">${num(s.ot)}</td></tr>`).join("")}</tbody></table></div><p class="muted small">同じスタッフの同じ日の日報が複数あっても、出勤日数は1日として数えます。</p></section>`;
}

const PM: Record<string, string> = { company_cash: "会社現金", company_card: "会社カード", bank_transfer: "銀行振込", staff_advance: "スタッフ立替", other: "その他" };
function viewExpenses() {
  const adv = S.expenses.filter((e) => e.status === "approved" && e.payment_method === "staff_advance" && !e.reimbursed);
  return `<h1>経費・立替</h1><p class="lead">現場シートの経費を承認し、「現場原価」と「販管費」に分けます。立替はここで精算します（経費は承認時に1回だけ計上し、精算はお金の支払いとして記録するので二重計上しません）。</p>
  ${!S.expenses.length ? `<div class="card muted">経費がありません。「今すぐ更新」で取り込んでください。</div>` : `<div class="tw"><table><thead><tr><th>利用日</th><th>氏名</th><th>現場</th><th>科目</th><th>区分</th><th>支払先</th><th class="n">税込</th><th class="n">税抜</th><th>支払方法</th><th>状態</th><th>操作</th></tr></thead><tbody>
  ${S.expenses.map((e) => `<tr><td>${e.used_on}</td><td>${esc(emp(e.employee_id)?.name ?? "")}</td><td>${esc(proj(e.project_id)?.label ?? "")}</td><td>${esc(CATS.find((c) => c.id === e.category_id)?.name ?? "")}</td><td>${e.classification === "project_cost" ? "現場原価" : "販管費"}</td><td>${esc(e.payee)}</td><td class="n">${yen(e.amount_incl)}</td><td class="n">${yen(e.amount_excl)}</td><td>${PM[e.payment_method]}${e.payment_method === "staff_advance" ? (e.reimbursed ? badge("精算済", "green") : badge("未精算", "orange")) : ""}</td><td>${badge(RS[e.status][0], RS[e.status][1])}</td><td class="nw">${e.status === "pending" ? `<button class="btn sm ok" data-act="exok" data-id="${e.id}">承認</button> <button class="btn sm sec" data-act="exng" data-id="${e.id}">却下</button>` : ""}</td></tr>`).join("")}</tbody></table></div>`}
  <section class="card"><h2>立替精算</h2>${adv.length ? `<ul>${adv.map((e) => `<li>${esc(emp(e.employee_id)?.name ?? "")}　${e.used_on}　${esc(e.payee)}　${yen(e.amount_incl)}</li>`).join("")}</ul><button class="btn ok" data-act="reimburse">承認済みの立替をすべて精算済みにする</button>` : `<p class="muted">未精算の立替はありません（未承認の立替は精算できません）。</p>`}</section>`;
}

const ET: Record<string, string> = { monthly: "固定給（月給）", daily: "日当", manday: "人工単価", outsource: "外注" };
function viewPayroll() {
  const pr = payroll();
  const done = S.payrollMonth === MONTH;
  return `<h1>人件費（経営管理用の支給見込）</h1><p class="lead">承認済みの日報と支給単価から計算します（正式な給与計算ではありません）。本番では給与の閲覧権限がある人だけが見られます。</p>
  <div class="row"><button class="btn big" data-act="payroll">2026年11月の人件費を計算する</button>${done ? badge("計算済み（PLに反映）", "green") : badge("未計算（PLの人件費は0円）", "orange")}</div>
  <div class="tw"><table><thead><tr><th>スタッフ</th><th>形態</th><th>支給単価</th><th class="n">出勤日数</th><th class="n">人工</th><th class="n">基本</th><th class="n">残業代</th><th class="n">合計</th><th>配賦先</th></tr></thead><tbody>
  ${pr.map((p) => `<tr><td>${esc(p.e.name)}</td><td>${ET[p.e.type]}</td><td>${yen(p.e.rate.monthly_salary ?? p.e.rate.daily_wage ?? p.e.rate.manday_rate ?? p.e.rate.outsource_rate ?? 0)}${p.e.type === "monthly" ? "/月" : "/人工"}</td><td class="n">${p.c.work_days}</td><td class="n">${fromX100(p.c.man_days_x100)}</td><td class="n">${yen(p.c.base)}</td><td class="n">${yen(p.c.overtime)}</td><td class="n b">${yen(p.total)}</td><td class="small">${[...p.c.allocations].map(([k, v]) => `${k === null ? "本部負担" : proj(k)?.label} ${yen(v)}`).join("／")}</td></tr>`).join("")}
  </tbody></table></div>
  <p class="muted small">日当・人工単価・外注：承認済人工数×単価＋残業。固定給：人工の割合で現場に配賦し、残り（標準22日に満たない分）は本部負担（販管費）。配賦の合計は人件費と必ず一致します。</p>`;
}

function viewInvoices() {
  return `<h1>請求書</h1><p class="lead">取引先を選ぶと、2026年11月の承認済み日報から「人工数×請求単価」「残業時間×残業単価」を自動で取り込みます。すでに請求した日報は入りません（二重請求の防止）。</p>
  <section class="card"><h2>請求書を作る</h2>${CLIENTS.map((c) => `<div class="row"><b>${esc(c)}</b><span class="muted">請求できる日報 ${billable(c).length}件</span><button class="btn" data-act="draft" data-c="${esc(c)}">明細を自動で取り込む（下書き作成）</button></div>`).join("")}</section>
  ${S.invoices.length ? `<div class="tw"><table><thead><tr><th>請求書番号</th><th>取引先</th><th>請求日</th><th>支払期限</th><th class="n">請求額</th><th class="n">未入金</th><th>状態</th></tr></thead><tbody>${[...S.invoices].reverse().map((i) => `<tr><td><a href="#inv-${i.id}"><b>${esc(i.number ?? "下書き")}</b></a></td><td>${esc(i.client)}</td><td>${i.issue}</td><td>${i.due}</td><td class="n">${yen(i.total)}</td><td class="n">${i.status === "issued" ? yen(i.total - i.paid) : "-"}</td><td>${i.status === "draft" ? badge("下書き", "orange") : i.paid >= i.total ? badge("入金済", "green") : i.paid ? badge("一部入金", "yellow") : badge("確定", "navy")}</td></tr>`).join("")}</tbody></table></div>` : ""}`;
}
function viewInvoice(inv: Inv) {
  return `<h1>${inv.number ? `請求書 ${esc(inv.number)}` : "請求書（下書き）"}</h1><p class="lead">${esc(inv.client)}・2026年11月分　${inv.status === "draft" ? badge("下書き（未確定）", "orange") : badge("確定", "navy")}</p>
  <div class="row">${inv.status === "draft" ? `<button class="btn big" data-act="issue" data-id="${inv.id}">確定して請求書番号を付ける</button><button class="btn big sec" data-act="discard" data-id="${inv.id}">下書きを破棄</button>` : `<button class="btn big ok" data-act="pay" data-id="${inv.id}">入金を登録</button>`}</div>
  <div class="ed"><section class="card"><h2>明細</h2><div class="tw"><table><thead><tr><th>品目・作業内容</th><th class="n">数量</th><th>単位</th><th class="n">単価</th><th class="n">金額</th></tr></thead><tbody>${inv.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="n">${esc(i.quantity)}</td><td>${esc(i.unit)}</td><td class="n">${yen(i.unitPrice)}</td><td class="n">${yen(i.amount)}</td></tr>`).join("")}</tbody></table></div>
  <dl class="tl"><dt>小計（税抜）</dt><dd>${yen(inv.subtotal)}</dd><dt>消費税（10%）</dt><dd>${yen(inv.tax)}</dd><dt class="gt">合計（税込）</dt><dd class="gt">${yen(inv.total)}</dd>${inv.status === "issued" ? `<dt>入金済み</dt><dd class="green">${yen(inv.paid)}</dd><dt class="b">未入金残高</dt><dd class="b orange">${yen(inv.total - inv.paid)}</dd>` : ""}</dl>
  <p class="muted small">本番では確定と同時にPDFを作り、非公開の保存場所（年/月/取引先）に保存します。</p></section>
  <section class="card"><h2>プレビュー（既存のATF請求書の書式）</h2><div id="pv"></div></section></div>`;
}
function renderPreview(inv: Inv) {
  const host = document.getElementById("pv");
  if (!host) return;
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const body = renderInvoiceBody({ number: inv.number ?? "（確定時に採番）", issueDate: inv.issue, dueDate: inv.due, subject: "11月分", clientName: inv.client, honorific: "御中", issuer: "担当者", company: COMPANY, items: inv.items, subtotal: inv.subtotal, breakdown: [{ rate: 10, base: inv.subtotal, tax: inv.tax }], total: inv.total, notes: "", paymentMethod: "口座振り込み", draft: inv.status !== "issued" });
  const w = host.clientWidth || 600;
  const scale = Math.min(1, w / 760);
  const css = INVOICE_CSS.replace(/@page[^}]*}/, "").replace(/body \{/, ".pg {");
  root.innerHTML = `<style>${css} .pg{width:760px;padding:24px;background:#fff;transform:scale(${scale});transform-origin:top left}.wrap{height:${Math.ceil(1060 * scale)}px;overflow:hidden}</style><div class="wrap"><div class="pg">${body}</div></div>`;
}

function viewPayments() {
  const rows = S.invoices.filter((i) => i.status === "issued");
  return `<h1>入金</h1><p class="lead">銀行とは接続していません。通帳を見て入金を登録します（自動で入金を検知する機能はありません）。</p>
  ${rows.length ? `<div class="tw"><table><thead><tr><th>請求書</th><th>取引先</th><th>支払期限</th><th class="n">請求金額</th><th class="n">入金額</th><th class="n">未入金残高</th><th>状況</th><th></th></tr></thead><tbody>${rows.map((i) => `<tr><td>${esc(i.number!)}</td><td>${esc(i.client)}</td><td>${i.due}</td><td class="n">${yen(i.total)}</td><td class="n">${yen(i.paid)}</td><td class="n b">${yen(i.total - i.paid)}</td><td>${i.paid >= i.total ? badge("入金済", "green") : i.paid ? badge("一部入金", "yellow") : badge("未入金", "orange")}</td><td>${i.paid < i.total ? `<button class="btn sm ok" data-act="pay" data-id="${i.id}">入金を登録</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="card muted">確定した請求書がありません。</div>`}`;
}

const ROWS: [keyof PL, string, boolean?][] = [["sales", "売上高", true], ["labor", "　人件費"], ["outsource", "　外注費"], ["material", "　材料費"], ["transport", "　交通費（高速・駐車場）"], ["projectCost", "現場原価 計", true], ["grossProfit", "粗利益", true], ["sga", "販管費", true], ["operatingProfit", "営業利益", true]];
function viewPL() {
  const pl = monthlyPL();
  return `<h1>経営分析（PL）</h1><p class="lead">2026年11月（経営管理用。売上は確定した請求書、費用は承認済みの経費と人件費の支給見込）</p>
  <section class="card"><div class="tw"><table><tbody>${ROWS.map(([k, l, b]) => `<tr class="${b ? "b" : ""}"><td>${l}</td><td class="n ${Number(pl[k]) < 0 ? "red" : ""}">${yen(Number(pl[k]))}</td></tr>`).join("")}<tr><td>粗利益率</td><td class="n">${pct(pl.grossMargin)}</td></tr><tr><td>営業利益率</td><td class="n">${pct(pl.operatingMargin)}</td></tr></tbody></table></div>
  <div class="bars">${[["売上高", pl.sales, "#1e3a5f"], ["現場原価", pl.projectCost, "#c2791b"], ["販管費", pl.sga, "#7c5aa6"], ["営業利益", pl.operatingProfit, "#2f7d6d"]].map(([l, v, c]) => { const max = Math.max(1, pl.sales, pl.projectCost + pl.sga); return `<div class="br"><span>${l}</span><div class="bt"><i style="width:${Math.max(0, (Number(v) / max) * 100)}%;background:${c}"></i></div><span class="n">${yen(Number(v))}</span></div>`; }).join("")}</div>
  ${S.payrollMonth !== MONTH ? `<p class="orange b">人件費をまだ計算していません（「人件費」画面で計算すると反映されます）。</p>` : ""}</section>
  <section class="card"><h2>月締め</h2>${S.closed.includes(MONTH) ? `<p>${badge("締め済み", "navy")} 2026年11月は締め済みです。現場シートで11月の日報を変えても、本部のデータは上書きされず「確認が必要な変更」になります。</p><button class="btn sec" data-act="reopen">締めを解除（本番は管理者のみ・理由必須）</button>` : `<button class="btn" data-act="close">2026年11月を締める</button><p class="muted small">本番では、未承認の日報・経費や未対応の変更があると締められません（体験版は簡略化）。</p>`}</section>`;
}

// ---------- ルーティング・操作 ----------
let sheetTab: "reports" | "expenses" | "master" = "reports";
let hiddenCols = false;
const NAV: [string, string][] = [["home", "ホーム"], ["sheet", "現場シート（体験用）"], ["sync", "スプレッドシート連携"], ["conflicts", "確認が必要な変更"], ["reports", "日報・人工"], ["expenses", "経費・立替"], ["payroll", "人件費"], ["invoices", "請求書"], ["payments", "入金"], ["pl", "経営分析・月締め"]];
function navHtml() {
  const b: Record<string, number> = { conflicts: S.conflicts.length, reports: S.reports.filter((r) => r.status === "pending").length, expenses: S.expenses.filter((e) => e.status === "pending").length, sync: S.errors.length };
  return NAV.map(([h, l]) => `<a href="#${h}" class="${(location.hash.slice(1) || "home") === h ? "on" : ""} ${h === "sheet" ? "sheetlink" : ""}">${l}${b[h] ? `<span class="nb">${b[h]}</span>` : ""}</a>`).join("") + `<button class="reset" data-act="reset">体験データを最初に戻す</button>`;
}
function route() {
  const h = location.hash.slice(1) || "home";
  let html = "";
  let inv: Inv | undefined;
  if (h.startsWith("inv-")) { inv = S.invoices.find((i) => i.id === h.slice(4)); html = inv ? viewInvoice(inv) : viewInvoices(); }
  else html = ({ home: viewHome, sheet: viewSheet, sync: viewSync, conflicts: viewConflicts, reports: viewReports, expenses: viewExpenses, payroll: viewPayroll, invoices: viewInvoices, payments: viewPayments, pl: viewPL } as Record<string, () => string>)[h]?.() ?? viewHome();
  app.innerHTML = html;
  document.getElementById("nav")!.innerHTML = navHtml();
  if (inv) renderPreview(inv);
}
let tt = 0;
function toast(m: string) { const t = document.getElementById("toast")!; t.textContent = m; t.hidden = false; clearTimeout(tt); tt = window.setTimeout(() => (t.hidden = true), 6000); }
function ask(title: string, body: string, onOk: (v: string) => void, input?: { label: string; value: string }) {
  const d = document.getElementById("dlg")!;
  d.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><p>${body}</p>${input ? `<label class="fl">${esc(input.label)}<input id="dlg-in" value="${esc(input.value)}"></label>` : ""}<div class="row end"><button class="btn sec" id="dlg-no">やめる</button><button class="btn" id="dlg-ok">実行する</button></div></div>`;
  d.hidden = false;
  document.getElementById("dlg-no")!.onclick = () => (d.hidden = true);
  document.getElementById("dlg-ok")!.onclick = () => { const v = (document.getElementById("dlg-in") as HTMLInputElement | null)?.value ?? ""; d.hidden = true; onOk(v); };
}

document.addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.cell) {
    const [r, c] = el.dataset.cell.split(",").map(Number);
    const grid = sheetTab === "reports" ? S.sheet.reports : S.sheet.expenses;
    grid[r][c] = el.value;
    const idCol = sheetTab === "reports" ? 8 : 9;
    if (!grid[r][idCol]) { grid[r][idCol] = uid(); grid[r][idCol + 1] = now(); } // Apps Script の自動ID付与をまねる
    grid[r][idCol + 2] = now();
    save();
  }
  if (el.dataset.act === "hidden") { hiddenCols = el.checked; route(); }
  if (el.dataset.act === "allchk") document.querySelectorAll<HTMLInputElement>(".rchk").forEach((c) => (c.checked = el.checked));
});
document.addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!el || el.tagName === "INPUT") return;
  const id = el.dataset.id ?? "";
  const go = (h: string) => { if (location.hash === `#${h}`) route(); else location.hash = h; };
  switch (el.dataset.act) {
    case "stab": sheetTab = el.dataset.k as typeof sheetTab; route(); break;
    case "addrow": { const g = sheetTab === "reports" ? S.sheet.reports : S.sheet.expenses; const t = todayJST().replace(/-/g, "/"); g.push(sheetTab === "reports" ? [t < "2026/12/01" ? t : "2026/11/26", "", "", "", "1", "", "", "", "", "", ""] : ["2026/11/26", "", "", "", "", "", "", "", "", "", "", ""]); save(); route(); toast("行を追加しました。黄色の欄を入力してください"); break; }
    case "copyrow": { const g = sheetTab === "reports" ? S.sheet.reports : S.sheet.expenses; if (g.length > 1) { g.push([...g[g.length - 1]]); save(); route(); toast("最後の行をコピーしました（同じレコードIDの行ができます）"); } break; }
    case "delrow": { const g = sheetTab === "reports" ? S.sheet.reports : S.sheet.expenses; g.splice(Number(el.dataset.i), 1); save(); route(); toast("行を削除しました。取り込むと「確認が必要な変更」になります（本部のデータは消えません）"); break; }
    case "gosync": go("sync"); break;
    case "sync": toast(`取り込みました：${runSync()}`); route(); break;
    case "push": pushMasters(); toast("現場シートの補助マスタ（プルダウンの選択肢）を更新しました"); route(); break;
    case "approve1": { const r = S.reports.find((x) => x.id === id)!; if (isClosed(r.work_date)) return toast("締め済みの月の日報は変更できません"); r.status = "approved"; save(); route(); toast("承認しました"); break; }
    case "approveSel": { const ids = [...document.querySelectorAll<HTMLInputElement>(".rchk:checked")].map((c) => c.value); if (!ids.length) return toast("日報を選んでください"); let n = 0; for (const x of S.reports) if (ids.includes(x.id) && !isClosed(x.work_date)) { x.status = "approved"; n++; } save(); route(); toast(`${n}件を承認しました`); break; }
    case "return1": ask("日報の差し戻し", "差し戻しの理由（現場への連絡用）を入力してください。", (v) => { if (!v.trim()) return toast("理由を入力してください"); S.reports.find((x) => x.id === id)!.status = "returned"; save(); route(); toast("差し戻しました"); }, { label: "理由", value: "" }); break;
    case "cf": {
      const c = S.conflicts.find((x) => x.id === id)!;
      const accept = el.dataset.d === "accept";
      const key = `${c.tab}:${c.sheetId}`;
      if (accept && c.kind !== "duplicate_id") {
        const lock = c.entityId ? lockOf(c.tab, c.entityId) : null;
        if (lock === "closed") return toast("締め済みの月です。先に締めを解除してください");
        if (lock === "billed") return toast("請求済みの日報です。先に請求書を取り消してください");
        if (c.kind === "deleted") { if (lock) return toast("承認済みのデータは削除できません。「本部の内容を残す」を選んでください"); S.reports = S.reports.filter((x) => x.id !== c.entityId); S.expenses = S.expenses.filter((x) => x.id !== c.entityId); delete S.recs[key]; }
        else { applyData(c.tab, c.entityId!, c.after!); if (c.tab === "report") S.reports.find((x) => x.id === c.entityId)!.status = "pending"; else S.expenses.find((x) => x.id === c.entityId)!.status = "pending"; S.recs[key].hash = String(c.after!._hash); S.recs[key].state = "active"; }
      } else if (c.after?._hash && S.recs[key]) { S.recs[key].hash = String(c.after._hash); S.recs[key].state = "active"; }
      S.conflicts = S.conflicts.filter((x) => x.id !== id);
      save(); route(); toast(accept ? "現場の内容を採用しました（承認済みのものは「未確認」に戻りました）" : "本部の内容を残しました（変更前後は履歴に残ります）");
      break;
    }
    case "exok": S.expenses.find((x) => x.id === id)!.status = "approved"; save(); route(); toast("承認しました"); break;
    case "exng": S.expenses.find((x) => x.id === id)!.status = "rejected"; save(); route(); toast("却下しました"); break;
    case "reimburse": { let t = 0; for (const x of S.expenses) if (x.status === "approved" && x.payment_method === "staff_advance" && !x.reimbursed) { x.reimbursed = true; t += x.amount_incl; } save(); route(); toast(`立替精算を記録しました（${yen(t)}）`); break; }
    case "payroll": S.payrollMonth = MONTH; save(); route(); toast("人件費（支給見込）を計算しました。PLに反映されます"); break;
    case "draft": { const r = draftInvoice(el.dataset.c!); if (r.startsWith("請求")) toast(r); else location.hash = `inv-${r}`; break; }
    case "issue": ask("請求書の確定", `合計 <b>${yen(S.invoices.find((i) => i.id === id)!.total)}</b>（税込）で確定します。確定すると請求書番号が決まり、内容は変更できません。`, () => { const inv = S.invoices.find((i) => i.id === id)!; S.seq++; inv.number = `202611-${String(S.seq).padStart(4, "0")}`; inv.status = "issued"; save(); route(); toast(`確定しました（請求書番号 ${inv.number}）`); }); break;
    case "discard": { S.invoices = S.invoices.filter((i) => i.id !== id); for (const r of S.reports) if (r.invoiceId === id) r.invoiceId = null; save(); go("invoices"); toast("下書きを破棄しました。日報は未請求に戻りました"); break; }
    case "pay": { const inv = S.invoices.find((i) => i.id === id)!; ask("入金の登録", `${esc(inv.number!)}　未入金残高 ${yen(inv.total - inv.paid)}<br>通帳に入った金額を入力してください（一部入金もできます）。`, (v) => { const n = Number(v.normalize("NFKC").replace(/[,¥円\s]/g, "")); if (!Number.isInteger(n) || n <= 0) return toast("金額を数字で入力してください"); if (n > inv.total - inv.paid) return toast("未入金残高を超えています"); inv.paid += n; save(); route(); toast(inv.paid >= inv.total ? "入金済みになりました" : `一部入金：未入金残高 ${yen(inv.total - inv.paid)}`); }, { label: "入金額", value: String(inv.total - inv.paid) }); break; }
    case "close": S.closed.push(MONTH); save(); route(); toast("2026年11月を締めました"); break;
    case "reopen": ask("締めの解除", "解除の理由を入力してください（本番では記録されます）。", (v) => { if (!v.trim()) return toast("理由を入力してください"); S.closed = S.closed.filter((m) => m !== MONTH); save(); route(); toast("締めを解除しました"); }, { label: "理由", value: "" }); break;
    case "reset": ask("体験データを最初に戻す", "入力した内容をすべて消して、最初の状態に戻します。", () => { S = seed(); save(); go("home"); toast("最初の状態に戻しました"); }); break;
  }
});
window.addEventListener("hashchange", route);
window.addEventListener("resize", () => { const h = location.hash.slice(1); if (h.startsWith("inv-")) { const inv = S.invoices.find((i) => i.id === h.slice(4)); if (inv) renderPreview(inv); } });
S = load() ?? seed();
save();
route();
void monthEnd;
