// 金額計算の共通関数。すべて整数（円）で計算し、浮動小数点の誤差を出さない。
// 数量は 1000倍した整数（quantityX1000）で扱う。例：0.5人工 → 500、1.5人工 → 1500。

export type Rounding = "ROUND" | "FLOOR" | "CEIL";
export type TaxCategory = "T10" | "T8" | "EXEMPT" | "NONTAX";
export type PriceMode = "EXCLUSIVE" | "INCLUSIVE";

export const TAX_CATEGORIES: { value: TaxCategory; label: string; rate: number }[] = [
  { value: "T10", label: "10%", rate: 10 },
  { value: "T8", label: "8%（軽減）", rate: 8 },
  { value: "EXEMPT", label: "非課税", rate: 0 },
  { value: "NONTAX", label: "不課税", rate: 0 },
];

export const ROUNDING_LABELS: Record<Rounding, string> = {
  ROUND: "四捨五入",
  FLOOR: "切り捨て",
  CEIL: "切り上げ",
};

export function taxRateOf(cat: string): number {
  return cat === "T10" ? 10 : cat === "T8" ? 8 : 0;
}

export function taxLabel(cat: string): string {
  return TAX_CATEGORIES.find((t) => t.value === cat)?.label ?? cat;
}

/** 整数の割り算を指定の端数処理で行う（numerator / denominator）。負の数にも対応。 */
export function divRound(numerator: number, denominator: number, mode: Rounding): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) {
    throw new Error("divRound: 整数以外または0で割ろうとしました");
  }
  if (denominator < 0) {
    numerator = -numerator;
    denominator = -denominator;
  }
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  const q = Math.floor(abs / denominator);
  const r = abs - q * denominator;
  let result: number;
  if (mode === "FLOOR") result = q; // 絶対値を切り捨て（0方向）
  else if (mode === "CEIL") result = r > 0 ? q + 1 : q; // 絶対値を切り上げ
  else result = r * 2 >= denominator ? q + 1 : q; // 四捨五入（0から遠い方へ）
  return sign * result;
}

/** 「1.5」のような文字列・数値を 1000倍の整数に変換する。小数第3位まで。 */
export function parseQuantity(input: string | number): number {
  const s = String(input).trim().replace(/[，,]/g, "").normalize("NFKC");
  if (!/^-?\d+(\.\d{0,3})?$/.test(s)) throw new Error(`数量の形式が正しくありません：${input}`);
  const neg = s.startsWith("-");
  const [i, f = ""] = s.replace("-", "").split(".");
  const v = Number(i) * 1000 + Number((f + "000").slice(0, 3));
  return neg ? -v : v;
}

export function formatQuantity(x1000: number): string {
  const neg = x1000 < 0;
  const a = Math.abs(x1000);
  const i = Math.floor(a / 1000);
  const f = String(a % 1000).padStart(3, "0").replace(/0+$/, "");
  return (neg ? "-" : "") + i.toLocaleString("ja-JP") + (f ? "." + f : "");
}

/** 数量×単価（数量は1000倍整数）。円未満は端数処理する。 */
export function lineAmount(quantityX1000: number, unitPrice: number, mode: Rounding = "ROUND"): number {
  return divRound(quantityX1000 * unitPrice, 1000, mode);
}

/** 「18,000」「¥18000」「１８０００」などを整数円にする。 */
export function parseYen(input: string | number | null | undefined): number {
  if (input === null || input === undefined || input === "") return 0;
  const s = String(input).normalize("NFKC").replace(/[¥￥,\s円]/g, "");
  if (!/^-?\d+$/.test(s)) throw new Error(`金額の形式が正しくありません：${input}`);
  const v = Number(s);
  if (!Number.isSafeInteger(v)) throw new Error("金額が大きすぎます");
  return v;
}

export function yen(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  return (n < 0 ? "-¥" : "¥") + Math.abs(n).toLocaleString("ja-JP");
}

export function num(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  return n.toLocaleString("ja-JP");
}

export interface CalcLine {
  quantityX1000: number;
  unitPrice: number;
  taxCategory: string;
  isDiscount?: boolean;
}

export interface RateBreakdown {
  taxCategory: TaxCategory;
  rate: number;
  /** 税抜の対象金額（値引き後） */
  base: number;
  tax: number;
  /** 税込の対象金額 */
  gross: number;
}

export interface InvoiceTotals {
  lineAmounts: number[];
  /** 税抜小計（値引き前） */
  subtotal: number;
  /** 値引き合計（税抜・正の数） */
  discountTotal: number;
  taxTotal: number;
  total: number;
  breakdown: RateBreakdown[];
}

const ORDER: TaxCategory[] = ["T10", "T8", "EXEMPT", "NONTAX"];

/**
 * 請求書の合計を計算する（インボイス制度に合わせ、税率ごとに1回だけ端数処理する）。
 * - 税抜入力：税率ごとの対象額 × 税率 → 端数処理
 * - 税込入力：税率ごとの税込額 × 税率 /(100+税率) → 端数処理、税抜 = 税込 − 税
 * 値引き行は負の金額として、同じ税率の対象額から差し引く。
 */
export function calcInvoice(lines: CalcLine[], opts: { priceMode?: PriceMode; rounding?: Rounding } = {}): InvoiceTotals {
  const priceMode = opts.priceMode ?? "EXCLUSIVE";
  const rounding = opts.rounding ?? "ROUND";
  const lineAmounts: number[] = [];
  const sums = new Map<TaxCategory, { pos: number; disc: number }>();
  for (const l of lines) {
    let amt = lineAmount(l.quantityX1000, l.unitPrice, rounding);
    if (l.isDiscount && amt > 0) amt = -amt;
    lineAmounts.push(amt);
    const cat = (ORDER.includes(l.taxCategory as TaxCategory) ? l.taxCategory : "T10") as TaxCategory;
    const s = sums.get(cat) ?? { pos: 0, disc: 0 };
    if (amt < 0) s.disc += -amt;
    else s.pos += amt;
    sums.set(cat, s);
  }
  const breakdown: RateBreakdown[] = [];
  let subtotal = 0;
  let discountTotal = 0;
  let taxTotal = 0;
  let total = 0;
  for (const cat of ORDER) {
    const s = sums.get(cat);
    if (!s) continue;
    const rate = taxRateOf(cat);
    const entered = s.pos - s.disc;
    let base: number, tax: number, gross: number;
    if (priceMode === "INCLUSIVE") {
      gross = entered;
      tax = rate ? divRound(gross * rate, 100 + rate, rounding) : 0;
      base = gross - tax;
      // 税込入力時の「値引き前小計・値引き」は税抜換算した額で表示する
      const posTax = rate ? divRound(s.pos * rate, 100 + rate, rounding) : 0;
      const posBase = s.pos - posTax;
      subtotal += posBase;
      discountTotal += posBase - base;
    } else {
      base = entered;
      tax = rate ? divRound(base * rate, 100, rounding) : 0;
      gross = base + tax;
      subtotal += s.pos;
      discountTotal += s.disc;
    }
    taxTotal += tax;
    total += gross;
    breakdown.push({ taxCategory: cat, rate, base, tax, gross });
  }
  return { lineAmounts, subtotal, discountTotal, taxTotal, total, breakdown };
}

/** 入力欄用の数量文字列（桁区切りなし）。1500 → "1.5" */
export function qtyString(x1000: number): string {
  return formatQuantity(x1000).replace(/,/g, "");
}
