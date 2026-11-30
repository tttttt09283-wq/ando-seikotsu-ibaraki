// 経営管理用PL（正式な会計帳簿ではない）
// 売上高 − 現場原価 ＝ 粗利益、粗利益 − 販管費 ＝ 営業利益。率は合計から計算し、分母0は「算出不可」(null)。
export interface PLInput {
  sales: number;
  labor: number;
  outsource: number;
  material: number;
  transport: number;
  tools: number;
  otherDirect: number;
  sga: number;
}
export interface PL extends PLInput {
  projectCost: number;
  grossProfit: number;
  grossMargin: number | null;
  operatingProfit: number;
  operatingMargin: number | null;
}
export function makePL(i: PLInput): PL {
  const projectCost = i.labor + i.outsource + i.material + i.transport + i.tools + i.otherDirect;
  const grossProfit = i.sales - projectCost;
  const operatingProfit = grossProfit - i.sga;
  return { ...i, projectCost, grossProfit, operatingProfit, grossMargin: i.sales ? grossProfit / i.sales : null, operatingMargin: i.sales ? operatingProfit / i.sales : null };
}
export function sumPL(list: PL[]): PL {
  const z: PLInput = { sales: 0, labor: 0, outsource: 0, material: 0, transport: 0, tools: 0, otherDirect: 0, sga: 0 };
  for (const p of list) for (const k of Object.keys(z) as (keyof PLInput)[]) z[k] += p[k];
  return makePL(z);
}
export const pct = (v: number | null) => (v === null ? "算出不可" : `${(v * 100).toFixed(1)}%`);
