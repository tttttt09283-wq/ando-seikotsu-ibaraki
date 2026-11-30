// 日報の金額計算と、日報から請求書明細への集計
import { divRound, formatQuantity, lineAmount } from "./money";
import { parts } from "./dates";

export const EXPENSE_KINDS = [
  { value: "TRANSPORT", label: "交通費", unit: "式" },
  { value: "HIGHWAY", label: "高速道路代", unit: "式" },
  { value: "PARKING", label: "駐車場代", unit: "式" },
  { value: "MATERIAL", label: "材料費", unit: "式" },
  { value: "OTHER", label: "その他経費", unit: "式" },
] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number]["value"];
export function expenseLabel(k: string): string {
  return EXPENSE_KINDS.find((e) => e.value === k)?.label ?? k;
}

export interface WorkLogLike {
  id: number;
  workDate: string;
  siteId: number | null;
  siteName: string;
  description: string;
  manDaysX1000: number;
  unitPrice: number;
  taxCategory: string;
  expenses: { kind: string; label: string; amount: number }[];
}

export function laborAmount(w: Pick<WorkLogLike, "manDaysX1000" | "unitPrice">): number {
  return lineAmount(w.manDaysX1000, w.unitPrice, "ROUND");
}
export function expenseTotal(w: Pick<WorkLogLike, "expenses">): number {
  return w.expenses.reduce((s, e) => s + e.amount, 0);
}
/** 日報の合計（税抜）＝ 人工数×人工単価 ＋ 交通費 ＋ 高速代 ＋ 駐車場代 ＋ 材料費 ＋ その他 */
export function workLogTotal(w: Pick<WorkLogLike, "manDaysX1000" | "unitPrice" | "expenses">): number {
  return laborAmount(w) + expenseTotal(w);
}
export function workLogTax(w: Pick<WorkLogLike, "manDaysX1000" | "unitPrice" | "expenses" | "taxCategory">): number {
  const rate = w.taxCategory === "T10" ? 10 : w.taxCategory === "T8" ? 8 : 0;
  return divRound(workLogTotal(w) * rate, 100, "ROUND");
}

/** 作業日をまとめて表示：「11/1・2・5、12/3」 */
export function formatWorkDates(dates: string[]): string {
  const uniq = [...new Set(dates)].sort();
  const groups: { ym: string; m: number; days: number[] }[] = [];
  for (const d of uniq) {
    const [y, m, day] = parts(d);
    const ym = `${y}-${m}`;
    const g = groups.find((x) => x.ym === ym);
    if (g) g.days.push(day);
    else groups.push({ ym, m, days: [day] });
  }
  return groups.map((g) => `${g.m}/${g.days.join("・")}`).join("、");
}

export type AggregationMode = "PER_LOG" | "SITE_PRICE" | "SPLIT_EXPENSE" | "SITE";
export const AGGREGATION_LABELS: Record<AggregationMode, string> = {
  PER_LOG: "日報ごとに明細を作る",
  SITE_PRICE: "同じ現場・同じ単価の人工をまとめる（経費は種類ごと）",
  SPLIT_EXPENSE: "人工は日報ごと、経費は現場ごとにまとめる",
  SITE: "現場ごとに1行（一式）にまとめる",
};

export interface DraftItem {
  siteName: string;
  workDateText: string;
  description: string;
  quantityX1000: number;
  unit: string;
  unitPrice: number;
  taxCategory: string;
}

/** 日報を請求書明細に変換する。集計しても合計金額は日報の合計と一致する。 */
export function aggregateWorkLogs(logs: WorkLogLike[], mode: AggregationMode): DraftItem[] {
  const sorted = [...logs].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
  const items: DraftItem[] = [];
  const pushExpensesBySite = (list: WorkLogLike[]) => {
    const map = new Map<string, { site: string; kind: string; label: string; amount: number; dates: string[]; tax: string }>();
    for (const w of list) {
      for (const e of w.expenses) {
        if (!e.amount) continue;
        const label = e.label || expenseLabel(e.kind);
        const key = `${w.siteName}|${e.kind}|${label}|${w.taxCategory}`;
        const cur = map.get(key) ?? { site: w.siteName, kind: e.kind, label, amount: 0, dates: [], tax: w.taxCategory };
        cur.amount += e.amount;
        cur.dates.push(w.workDate);
        map.set(key, cur);
      }
    }
    for (const v of map.values()) {
      items.push({ siteName: v.site, workDateText: formatWorkDates(v.dates), description: v.label, quantityX1000: 1000, unit: "式", unitPrice: v.amount, taxCategory: v.tax });
    }
  };

  if (mode === "PER_LOG") {
    for (const w of sorted) {
      if (w.manDaysX1000) {
        items.push({ siteName: w.siteName, workDateText: formatWorkDates([w.workDate]), description: w.description || "作業費", quantityX1000: w.manDaysX1000, unit: "人工", unitPrice: w.unitPrice, taxCategory: w.taxCategory });
      }
      for (const e of w.expenses) {
        if (!e.amount) continue;
        items.push({ siteName: w.siteName, workDateText: formatWorkDates([w.workDate]), description: e.label || expenseLabel(e.kind), quantityX1000: 1000, unit: "式", unitPrice: e.amount, taxCategory: w.taxCategory });
      }
    }
    return items;
  }
  if (mode === "SPLIT_EXPENSE") {
    for (const w of sorted) {
      if (w.manDaysX1000) {
        items.push({ siteName: w.siteName, workDateText: formatWorkDates([w.workDate]), description: w.description || "作業費", quantityX1000: w.manDaysX1000, unit: "人工", unitPrice: w.unitPrice, taxCategory: w.taxCategory });
      }
    }
    pushExpensesBySite(sorted);
    return items;
  }
  if (mode === "SITE") {
    const map = new Map<string, { site: string; amount: number; dates: string[]; tax: string }>();
    for (const w of sorted) {
      const key = `${w.siteName}|${w.taxCategory}`;
      const cur = map.get(key) ?? { site: w.siteName, amount: 0, dates: [], tax: w.taxCategory };
      cur.amount += workLogTotal(w);
      cur.dates.push(w.workDate);
      map.set(key, cur);
    }
    for (const v of map.values()) {
      items.push({ siteName: v.site, workDateText: formatWorkDates(v.dates), description: `${v.site || "工事"} 作業一式`, quantityX1000: 1000, unit: "式", unitPrice: v.amount, taxCategory: v.tax });
    }
    return items;
  }
  // SITE_PRICE（初期値）
  const labor = new Map<string, { site: string; desc: string; qty: number; price: number; dates: string[]; tax: string; amount: number }>();
  for (const w of sorted) {
    if (!w.manDaysX1000) continue;
    const key = `${w.siteName}|${w.unitPrice}|${w.taxCategory}`;
    const cur = labor.get(key) ?? { site: w.siteName, desc: w.description || "作業費", qty: 0, price: w.unitPrice, dates: [], tax: w.taxCategory, amount: 0 };
    cur.qty += w.manDaysX1000;
    cur.amount += laborAmount(w);
    cur.dates.push(w.workDate);
    if (cur.desc !== (w.description || "作業費")) cur.desc = "作業費";
    labor.set(key, cur);
  }
  for (const v of labor.values()) {
    // まとめた結果の数量×単価が日報の合計と一致することを確認（端数が出る場合は一式にする）
    if (lineAmount(v.qty, v.price, "ROUND") === v.amount) {
      items.push({ siteName: v.site, workDateText: formatWorkDates(v.dates), description: v.desc, quantityX1000: v.qty, unit: "人工", unitPrice: v.price, taxCategory: v.tax });
    } else {
      items.push({ siteName: v.site, workDateText: formatWorkDates(v.dates), description: `${v.desc}（${formatQuantity(v.qty)}人工）`, quantityX1000: 1000, unit: "式", unitPrice: v.amount, taxCategory: v.tax });
    }
  }
  pushExpensesBySite(sorted);
  return items;
}
