// 人件費（経営管理用の支給見込）の計算。正式な給与計算ではない。
// 日当・人工単価・外注：承認済人工数 × 支給単価 ＋ 残業時間 × 残業単価 ＋ 調整額
// 固定給：月給を「現場の人工数 ÷ max(月の人工数, 標準稼働日数)」の割合で現場に配賦し、残りは本部負担。
// 単価は適用開始日ごとに持ち、作業日時点の単価を使う（過去の確定原価は単価変更で変わらない）。
import { divRound } from "./money";

export type EmploymentType = "monthly" | "daily" | "manday" | "outsource";
export interface Rate { effective_from: string; monthly_salary: number | null; daily_wage: number | null; manday_rate: number | null; overtime_rate: number | null; outsource_rate: number | null }
export interface WorkRow { work_date: string; project_id: string; man_days_x100: number; overtime_x100: number }

export function rateAt(rates: Rate[], date: string): Rate | null {
  let best: Rate | null = null;
  for (const r of rates) if (r.effective_from <= date && (!best || r.effective_from > best.effective_from)) best = r;
  return best;
}

export interface PayrollCalc {
  work_days: number;
  man_days_x100: number;
  overtime_x100: number;
  base: number;
  overtime: number;
  /** 現場ごとの配賦（null = 本部負担）。調整額を含まない */
  allocations: Map<string | null, number>;
  missingRate: boolean;
}

export const STANDARD_WORK_DAYS = 22;

export function calcPayroll(type: EmploymentType, rates: Rate[], rows: WorkRow[], monthEnd: string): PayrollCalc {
  const alloc = new Map<string | null, number>();
  const add = (k: string | null, v: number) => alloc.set(k, (alloc.get(k) ?? 0) + v);
  const days = new Set(rows.map((r) => r.work_date)).size;
  const md = rows.reduce((s, r) => s + r.man_days_x100, 0);
  const ot = rows.reduce((s, r) => s + r.overtime_x100, 0);
  let base = 0;
  let overtime = 0;
  let missing = false;
  if (type === "monthly") {
    const rate = rateAt(rates, monthEnd);
    if (!rate || rate.monthly_salary === null) missing = true;
    base = rate?.monthly_salary ?? 0;
    for (const r of rows) {
      const rr = rateAt(rates, r.work_date);
      const o = divRound(r.overtime_x100 * (rr?.overtime_rate ?? 0), 100, "ROUND");
      overtime += o;
      add(r.project_id, o);
    }
    // 月給の配賦（端数は最大剰余法で合計を一致させる）
    const denom = Math.max(md, STANDARD_WORK_DAYS * 100);
    const byProject = new Map<string, number>();
    for (const r of rows) byProject.set(r.project_id, (byProject.get(r.project_id) ?? 0) + r.man_days_x100);
    const parts = [...byProject.entries()].map(([p, x]) => ({ p, exact: (base * x) / denom, floor: Math.floor((base * x) / denom) }));
    let allocated = parts.reduce((s, x) => s + x.floor, 0);
    const target = denom === md ? base : Math.round((base * md) / denom);
    const order = [...parts].sort((a, b) => b.exact - b.floor - (a.exact - a.floor));
    for (const x of order) { if (allocated >= target) break; x.floor++; allocated++; }
    for (const x of parts) add(x.p, x.floor);
    add(null, base - allocated);
  } else {
    for (const r of rows) {
      const rr = rateAt(rates, r.work_date);
      const unit = type === "manday" ? rr?.manday_rate : type === "daily" ? rr?.daily_wage : rr?.outsource_rate;
      if (unit === null || unit === undefined) missing = true;
      const b = divRound(r.man_days_x100 * (unit ?? 0), 100, "ROUND");
      const o = divRound(r.overtime_x100 * (rr?.overtime_rate ?? 0), 100, "ROUND");
      base += b;
      overtime += o;
      add(r.project_id, b + o);
    }
  }
  for (const [k, v] of alloc) if (v === 0 && k === null) alloc.delete(k);
  return { work_days: days, man_days_x100: md, overtime_x100: ot, base, overtime, allocations: alloc, missingRate: missing };
}

/** 売上（人工契約）：承認済人工数 × 請求単価 ＋ 残業時間 × 残業請求単価 */
export interface BillRate { effective_from: string; bill_manday_rate: number; bill_overtime_rate: number }
export function mandayRevenue(rows: WorkRow[], rates: BillRate[]) {
  const lines = new Map<string, { kind: "manday" | "overtime"; unit: number; qty_x100: number }>();
  for (const r of rows) {
    let best: BillRate | null = null;
    for (const x of rates) if (x.effective_from <= r.work_date && (!best || x.effective_from > best.effective_from)) best = x;
    const mr = best?.bill_manday_rate ?? 0;
    const or = best?.bill_overtime_rate ?? 0;
    const k1 = `m|${mr}`;
    lines.set(k1, { kind: "manday", unit: mr, qty_x100: (lines.get(k1)?.qty_x100 ?? 0) + r.man_days_x100 });
    if (r.overtime_x100) {
      const k2 = `o|${or}`;
      lines.set(k2, { kind: "overtime", unit: or, qty_x100: (lines.get(k2)?.qty_x100 ?? 0) + r.overtime_x100 });
    }
  }
  const out = [...lines.values()].map((l) => ({ ...l, amount: divRound(l.qty_x100 * l.unit, 100, "ROUND") }));
  return { lines: out, total: out.reduce((s, l) => s + l.amount, 0), missingRate: rates.length === 0 };
}

export function x100(dec: string | number): number {
  const s = String(dec);
  const [i, f = ""] = s.split(".");
  return Number(i) * 100 + Number((f + "00").slice(0, 2)) * (s.startsWith("-") ? -1 : 1);
}
export function fromX100(v: number): string {
  return (v / 100).toFixed(2).replace(/\.?0+$/, "") || "0";
}
