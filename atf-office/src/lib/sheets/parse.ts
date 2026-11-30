// 現場シートの1行を読み取り、検証して本部データの形にする（DBに依存しない純粋な関数）
import crypto from "node:crypto";
import { PAYMENT_METHODS } from "./layout";

export interface Masters {
  employees: Map<string, string>; // 名前 → id
  projects: Map<string, string>; // 現場名（シート表示名）→ id
  trades: Map<string, string>;
  categories: Map<string, { id: string; kind: "project_cost" | "sga" }>;
}

export interface RowError { reason: string; fix: string }

const clean = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

/** 「2026/11/30」「2026-11-30」「2026年11月30日」、シリアル値（46000 など）を YYYY-MM-DD に */
export function parseSheetDate(v: string): string | null {
  const s = clean(v);
  let m = s.match(/^(\d{4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})日?(?:\s.*)?$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return valid(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  m = s.match(/^(\d{1,2})[/月](\d{1,2})日?$/);
  if (m) return null; // 年がない日付は受け付けない
  return null;
}
function valid(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 小数（0.5 など）を100倍の整数で確認し、文字列で返す（浮動小数点を使わない） */
export function parseDecimal(v: string, maxDecimals = 2): string | null {
  const s = clean(v).replace(/[,，]/g, "").replace(/(人工|時間|h|H)$/, "");
  if (!new RegExp(`^\\d{1,3}(\\.\\d{1,${maxDecimals}})?$`).test(s)) return null;
  const [i, f = ""] = s.split(".");
  const x100 = Number(i) * 100 + Number((f + "00").slice(0, 2));
  return (x100 / 100).toFixed(2).replace(/\.?0+$/, "") || "0";
}
export function toX100(dec: string): number {
  const [i, f = ""] = dec.split(".");
  return Number(i) * 100 + Number((f + "00").slice(0, 2));
}

export function parseYen(v: string): number | null {
  const s = clean(v).replace(/[¥￥,，円\s]/g, "");
  if (!/^\d{1,10}$/.test(s)) return null;
  return Number(s);
}

export function hashContent(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  return crypto.createHash("sha256").update(JSON.stringify(keys.map((k) => [k, obj[k] ?? ""]))).digest("hex").slice(0, 32);
}

export interface ReportData {
  work_date: string;
  employee_id: string;
  project_id: string;
  trade_id: string | null;
  man_days: string;
  overtime_hours: string;
  description: string;
  notes: string;
}

export function parseReportRow(row: string[], masters: Masters): { data?: ReportData; errors: RowError[] } {
  const [date, name, site, trade, md, ot, desc, notes] = row.map(clean);
  const errors: RowError[] = [];
  const work_date = parseSheetDate(date);
  if (!date) errors.push({ reason: "作業日が空欄です", fix: "作業日を入力してください（例：2026/11/30）" });
  else if (!work_date) errors.push({ reason: `作業日「${date}」を日付として読めません`, fix: "2026/11/30 の形で入力してください" });
  const employee_id = masters.employees.get(name);
  if (!name) errors.push({ reason: "氏名が空欄です", fix: "氏名をプルダウンから選んでください" });
  else if (!employee_id) errors.push({ reason: `スタッフ「${name}」が本部に登録されていません`, fix: "本部でスタッフ登録するか、プルダウンから正しい氏名を選んでください" });
  const project_id = masters.projects.get(site);
  if (!site) errors.push({ reason: "現場名が空欄です", fix: "現場名をプルダウンから選んでください" });
  else if (!project_id) errors.push({ reason: `現場「${site}」が本部に登録されていません`, fix: "本部で現場を登録するか、プルダウンから正しい現場を選んでください" });
  let trade_id: string | null = null;
  if (trade) {
    trade_id = masters.trades.get(trade) ?? null;
    if (!trade_id) errors.push({ reason: `工種「${trade}」が登録されていません`, fix: "工種をプルダウンから選んでください" });
  }
  const man_days = parseDecimal(md);
  if (!md) errors.push({ reason: "人工数が空欄です", fix: "人工数を選んでください（0.5、1、1.5 など）" });
  else if (!man_days || toX100(man_days) <= 0 || toX100(man_days) > 300) errors.push({ reason: `人工数「${md}」が正しくありません`, fix: "0.5〜3 の範囲で入力してください" });
  const overtime_hours = ot ? parseDecimal(ot) : "0";
  if (ot && (!overtime_hours || toX100(overtime_hours) > 2400)) errors.push({ reason: `残業時間「${ot}」が正しくありません`, fix: "0〜24 の数字（時間）で入力してください" });
  if (errors.length) return { errors };
  return { data: { work_date: work_date!, employee_id: employee_id!, project_id: project_id!, trade_id, man_days: man_days!, overtime_hours: overtime_hours!, description: desc ?? "", notes: notes ?? "" }, errors };
}

export interface ExpenseData {
  used_on: string;
  employee_id: string | null;
  project_id: string | null;
  category_id: string;
  classification: "project_cost" | "sga";
  payee: string;
  amount_incl: number;
  payment_method: string;
  receipt_url: string;
  notes: string;
}

export function parseExpenseRow(row: string[], masters: Masters): { data?: ExpenseData; errors: RowError[] } {
  const [date, name, site, cat, payee, amount, method, receipt, notes] = row.map(clean);
  const errors: RowError[] = [];
  const used_on = parseSheetDate(date);
  if (!date) errors.push({ reason: "利用日が空欄です", fix: "利用日を入力してください" });
  else if (!used_on) errors.push({ reason: `利用日「${date}」を日付として読めません`, fix: "2026/11/30 の形で入力してください" });
  const employee_id = name ? (masters.employees.get(name) ?? null) : null;
  if (!name) errors.push({ reason: "氏名が空欄です", fix: "氏名を選んでください" });
  else if (!employee_id) errors.push({ reason: `スタッフ「${name}」が本部に登録されていません`, fix: "プルダウンから正しい氏名を選んでください" });
  const project_id = site ? (masters.projects.get(site) ?? null) : null;
  if (site && !project_id) errors.push({ reason: `現場「${site}」が本部に登録されていません`, fix: "プルダウンから正しい現場を選ぶか、現場に関係ない経費は空欄にしてください" });
  const c = masters.categories.get(cat);
  if (!cat) errors.push({ reason: "経費科目が空欄です", fix: "経費科目を選んでください" });
  else if (!c) errors.push({ reason: `経費科目「${cat}」が登録されていません`, fix: "プルダウンから経費科目を選んでください" });
  if (c?.kind === "project_cost" && !site) errors.push({ reason: `「${cat}」は現場の原価なので現場名が必要です`, fix: "現場名を選んでください" });
  const amount_incl = parseYen(amount);
  if (!amount) errors.push({ reason: "金額が空欄です", fix: "税込の金額を数字で入力してください" });
  else if (amount_incl === null || amount_incl <= 0) errors.push({ reason: `金額「${amount}」が正しくありません`, fix: "1円以上の数字で入力してください（例：1500）" });
  const payment_method = PAYMENT_METHODS[method];
  if (!method) errors.push({ reason: "支払方法が空欄です", fix: "支払方法を選んでください" });
  else if (!payment_method) errors.push({ reason: `支払方法「${method}」が正しくありません`, fix: "会社現金・会社カード・銀行振込・スタッフ立替・その他 から選んでください" });
  if (receipt && !/^https:\/\//.test(receipt)) errors.push({ reason: "領収書URLが https:// で始まっていません", fix: "Google ドライブなどの共有リンクを貼ってください" });
  if (errors.length) return { errors };
  return { data: { used_on: used_on!, employee_id, project_id, category_id: c!.id, classification: c!.kind, payee: payee ?? "", amount_incl: amount_incl!, payment_method: payment_method!, receipt_url: receipt ?? "", notes: notes ?? "" }, errors };
}

/** 税込金額から税抜・消費税（10%・四捨五入） */
export function splitTax(amountIncl: number, rate = 10): { excl: number; tax: number } {
  if (!rate) return { excl: amountIncl, tax: 0 };
  const num = amountIncl * rate;
  const den = 100 + rate;
  const q = Math.floor(num / den);
  const tax = (num - q * den) * 2 >= den ? q + 1 : q;
  return { excl: amountIncl - tax, tax };
}
