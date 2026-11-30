// 日付の共通関数。すべて日本時間（Asia/Tokyo）基準の「YYYY-MM-DD」文字列で扱う。
import { TZDate } from "@date-fns/tz";
import holidayJp from "@holiday-jp/holiday_jp";

export const TZ = "Asia/Tokyo";

export function todayJST(now: Date = new Date()): string {
  const d = new TZDate(now.getTime(), TZ);
  return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function nowJSTString(now: Date = new Date()): string {
  const d = new TZDate(now.getTime(), TZ);
  return `${todayJST(now)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function ymd(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isValidDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = parts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function parts(s: string): [number, number, number] {
  const [y, m, d] = s.split("-").map(Number);
  return [y, m, d];
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 日付を n 日ずらす */
export function addDays(s: string, n: number): string {
  const [y, m, d] = parts(s);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** 年月を n か月ずらす（[年, 月]） */
export function addMonths(y: number, m: number, n: number): [number, number] {
  const idx = y * 12 + (m - 1) + n;
  return [Math.floor(idx / 12), (idx % 12) + 1];
}

/** 日付の差（b − a）の日数 */
export function diffDays(a: string, b: string): number {
  const [y1, m1, d1] = parts(a);
  const [y2, m2, d2] = parts(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** 月の「d日」。d が 31 以上または月の日数を超える場合は月末にする。 */
export function dayOfMonth(y: number, m: number, d: number): string {
  return ymd(y, m, Math.min(d, daysInMonth(y, m)));
}

export function monthStart(y: number, m: number): string {
  return ymd(y, m, 1);
}
export function monthEnd(y: number, m: number): string {
  return ymd(y, m, daysInMonth(y, m));
}

export function weekday(s: string): number {
  const [y, m, d] = parts(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isHoliday(s: string): boolean {
  const [y, m, d] = parts(s);
  return holidayJp.isHoliday(new Date(y, m - 1, d));
}

export function holidayName(s: string): string | null {
  const [y, m, d] = parts(s);
  const r = holidayJp.between(new Date(y, m - 1, d), new Date(y, m - 1, d));
  return r[0]?.name ?? null;
}

/** 土日・祝日・年末年始（12/31〜1/3）を銀行休業日とする */
export function isBankHoliday(s: string): boolean {
  const w = weekday(s);
  if (w === 0 || w === 6) return true;
  const [, m, d] = parts(s);
  if ((m === 12 && d === 31) || (m === 1 && d <= 3)) return true;
  return isHoliday(s);
}

export type HolidayAdjust = "NONE" | "BEFORE" | "AFTER";

export function adjustForHoliday(s: string, mode: HolidayAdjust | string): string {
  if (mode !== "BEFORE" && mode !== "AFTER") return s;
  const step = mode === "BEFORE" ? -1 : 1;
  let cur = s;
  for (let i = 0; i < 15 && isBankHoliday(cur); i++) cur = addDays(cur, step);
  return cur;
}

export interface PaymentTerms {
  /** 締め日（1〜28、31 = 月末） */
  closingDay: number;
  /** 支払月（0 = 当月、1 = 翌月、2 = 翌々月） */
  payMonths: number;
  /** 支払日（1〜28、31 = 月末） */
  payDay: number;
  holidayAdjust?: HolidayAdjust | string;
}

/** 基準日を含む締め期間の締め日を求める（例：20日締めで 11/25 → 12/20） */
export function closingDateFor(date: string, closingDay: number): string {
  const [y, m, d] = parts(date);
  const thisClose = dayOfMonth(y, m, closingDay);
  if (d <= parts(thisClose)[2]) return thisClose;
  const [ny, nm] = addMonths(y, m, 1);
  return dayOfMonth(ny, nm, closingDay);
}

/** 締め日から締め期間（開始日〜締め日）を求める */
export function closingPeriod(closingDate: string, closingDay: number): { start: string; end: string } {
  const [y, m] = parts(closingDate);
  const [py, pm] = addMonths(y, m, -1);
  const prevClose = dayOfMonth(py, pm, closingDay);
  return { start: addDays(prevClose, 1), end: closingDate };
}

/** 支払条件から支払期限を計算する。基準日は「締め期間の最終日（対象期間の末日）」または請求日。 */
export function calcDueDate(baseDate: string, terms: PaymentTerms): string {
  const close = closingDateFor(baseDate, terms.closingDay);
  const [y, m] = parts(close);
  const [py, pm] = addMonths(y, m, terms.payMonths);
  const due = dayOfMonth(py, pm, terms.payDay);
  return adjustForHoliday(due, terms.holidayAdjust ?? "NONE");
}

export function termsLabel(t: PaymentTerms): string {
  const c = t.closingDay >= 31 ? "月末" : `${t.closingDay}日`;
  const pm = ["当月", "翌月", "翌々月", "3か月後"][t.payMonths] ?? `${t.payMonths}か月後`;
  const pd = t.payDay >= 31 ? "末" : `${t.payDay}日`;
  return `${c}締め・${pm}${pd}払い`;
}

/** 年度（開始月を指定）の範囲 */
export function fiscalYearRange(fy: number, startMonth: number): { start: string; end: string } {
  const start = monthStart(fy, startMonth);
  const [ey, em] = addMonths(fy, startMonth, 11);
  return { start, end: monthEnd(ey, em) };
}

export function fiscalYearOf(date: string, startMonth: number): number {
  const [y, m] = parts(date);
  return m >= startMonth ? y : y - 1;
}

export function jpDate(s: string | null | undefined): string {
  if (!s) return "";
  const [y, m, d] = parts(s);
  return `${y}年${m}月${d}日`;
}

/** 令和表記（2019-05-01 以降） */
export function warekiDate(s: string | null | undefined): string {
  if (!s) return "";
  const [y, m, d] = parts(s);
  if (s >= "2019-05-01") return `令和${y - 2018 === 1 ? "元" : y - 2018}年${m}月${d}日`;
  return jpDate(s);
}

export function shortDate(s: string | null | undefined): string {
  if (!s) return "";
  const [, m, d] = parts(s);
  return `${m}/${d}`;
}

export function monthsBetween(start: string, end: string): [number, number][] {
  const out: [number, number][] = [];
  let [y, m] = parts(start);
  const [ey, em] = parts(end);
  while (y < ey || (y === ey && m <= em)) {
    out.push([y, m]);
    [y, m] = addMonths(y, m, 1);
  }
  return out;
}
