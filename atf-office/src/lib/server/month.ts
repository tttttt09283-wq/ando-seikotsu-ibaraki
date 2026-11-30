import { todayJST, parts, monthEnd } from "@/lib/calc/dates";
/** 画面の「対象月」：?month=2026-11 → { start, end, label } */
export function pickMonth(v?: string) {
  const ym = v && /^\d{4}-\d{2}$/.test(v) ? v : todayJST().slice(0, 7);
  const [y, m] = parts(`${ym}-01`);
  return { ym, start: `${ym}-01`, end: monthEnd(y, m), label: `${y}年${m}月` };
}
