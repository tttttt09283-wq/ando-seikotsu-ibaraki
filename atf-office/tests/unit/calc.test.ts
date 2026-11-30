import { describe, it, expect } from "vitest";
import { calcPayroll, mandayRevenue, rateAt, x100 } from "@/lib/calc/labor";
import { makePL, sumPL } from "@/lib/calc/pl";
import { parseReportRow, parseExpenseRow, parseDecimal, parseSheetDate, splitTax, hashContent } from "@/lib/sheets/parse";
import { calcInvoice } from "@/lib/calc/money";

const R = (from: string, o: Partial<{ monthly_salary: number; daily_wage: number; manday_rate: number; overtime_rate: number; outsource_rate: number }>) => ({ effective_from: from, monthly_salary: null, daily_wage: null, manday_rate: null, overtime_rate: null, outsource_rate: null, ...o });
const w = (d: string, p: string, md: string, ot = "0") => ({ work_date: d, project_id: p, man_days_x100: x100(md), overtime_x100: x100(ot) });

describe("人件費（支給見込）", () => {
  it("人工単価：承認済人工数×単価＋残業。月途中の単価変更は作業日で切り替え", () => {
    const rates = [R("2026-11-01", { manday_rate: 15000, overtime_rate: 2000 }), R("2026-11-16", { manday_rate: 16000, overtime_rate: 2000 })];
    const c = calcPayroll("manday", rates, [w("2026-11-10", "A", "1", "2"), w("2026-11-20", "B", "0.5")], "2026-11-30");
    expect(c.base).toBe(15000 + 8000);
    expect(c.overtime).toBe(4000);
    expect(c.allocations.get("A")).toBe(19000);
    expect(c.allocations.get("B")).toBe(8000);
    expect(rateAt(rates, "2026-11-15")!.manday_rate).toBe(15000);
  });
  it("固定給：人工の割合で現場へ配賦し、残りは本部負担（合計は月給と一致）", () => {
    const c = calcPayroll("monthly", [R("2026-11-01", { monthly_salary: 300000 })], [w("2026-11-02", "A", "1"), w("2026-11-03", "A", "1"), w("2026-11-04", "B", "1")], "2026-11-30");
    const total = [...c.allocations.values()].reduce((s, v) => s + v, 0);
    expect(total).toBe(300000);
    expect(c.allocations.get("A")).toBe(27273);
    expect(c.allocations.get("B")).toBe(13636);
    expect(c.allocations.get(null)).toBe(300000 - 27273 - 13636);
  });
  it("固定給で人工が標準日数以上なら全額を現場へ（端数も一致）", () => {
    const rows = Array.from({ length: 23 }, (_, i) => w(`2026-11-${String(i + 1).padStart(2, "0")}`, i % 3 ? "A" : "B", "1"));
    const c = calcPayroll("monthly", [R("2026-11-01", { monthly_salary: 333333 })], rows, "2026-11-30");
    expect([...c.allocations.values()].reduce((s, v) => s + v, 0)).toBe(333333);
    expect(c.allocations.has(null)).toBe(false);
  });
  it("単価未登録を知らせる", () => {
    expect(calcPayroll("daily", [], [w("2026-11-01", "A", "1")], "2026-11-30").missingRate).toBe(true);
  });
});

describe("売上（人工契約）", () => {
  it("承認済人工数×請求単価＋残業請求", () => {
    const r = mandayRevenue([w("2026-11-10", "A", "1", "2"), w("2026-11-16", "A", "3")], [{ effective_from: "2026-11-01", bill_manday_rate: 18000, bill_overtime_rate: 2500 }]);
    expect(r.total).toBe(72000 + 5000);
  });
  it("添付請求書の例：18,000＋1,015＋54,000 → 税込 80,317", () => {
    const t = calcInvoice([{ quantityX1000: 1000, unitPrice: 18000, taxCategory: "T10" }, { quantityX1000: 1000, unitPrice: 1015, taxCategory: "T10" }, { quantityX1000: 3000, unitPrice: 18000, taxCategory: "T10" }]);
    expect([t.subtotal, t.taxTotal, t.total]).toEqual([73015, 7302, 80317]);
  });
});

describe("PL", () => {
  it("粗利益・営業利益・率（分母0は算出不可）", () => {
    const p = makePL({ sales: 1000000, labor: 400000, outsource: 100000, material: 50000, transport: 10000, tools: 0, otherDirect: 0, sga: 200000 });
    expect(p.grossProfit).toBe(440000);
    expect(p.operatingProfit).toBe(240000);
    expect(p.operatingMargin).toBeCloseTo(0.24);
    expect(makePL({ sales: 0, labor: 1, outsource: 0, material: 0, transport: 0, tools: 0, otherDirect: 0, sga: 0 }).grossMargin).toBeNull();
  });
  it("年間の率は合計から出し直す（月の率の平均ではない）", () => {
    const a = makePL({ sales: 100, labor: 50, outsource: 0, material: 0, transport: 0, tools: 0, otherDirect: 0, sga: 0 });
    const b = makePL({ sales: 900, labor: 100, outsource: 0, material: 0, transport: 0, tools: 0, otherDirect: 0, sga: 0 });
    expect(sumPL([a, b]).grossMargin).toBeCloseTo(850 / 1000);
  });
});

describe("シートの値の読み取り", () => {
  const masters = { employees: new Map([["山田 太郎", "e1"]]), projects: new Map([["松原現場", "p1"]]), trades: new Map([["配管", "t1"]]), categories: new Map([["材料費", { id: "c1", kind: "project_cost" as const }], ["燃料費", { id: "c2", kind: "sga" as const }]]) };
  it("日付・人工数・残業", () => {
    expect(parseSheetDate("2026/11/30")).toBe("2026-11-30");
    expect(parseSheetDate("46000")).toBe("2025-12-09");
    expect(parseSheetDate("2026/02/30")).toBeNull();
    expect(parseDecimal("１．５")).toBe("1.5");
    expect(parseDecimal("1.555")).toBeNull();
  });
  it("日報の検証（必須・不明なスタッフ・範囲外の人工）", () => {
    expect(parseReportRow(["2026/11/30", "山田 太郎", "松原現場", "配管", "1", "", "", ""], masters).data?.man_days).toBe("1");
    const bad = parseReportRow(["", "誰か", "", "", "5", "-1", "", ""], masters);
    expect(bad.errors.length).toBeGreaterThanOrEqual(4);
  });
  it("経費：現場原価の科目は現場が必須。税込から税抜・消費税", () => {
    expect(parseExpenseRow(["2026/11/30", "山田 太郎", "", "材料費", "", "1100", "会社現金", "", ""], masters).errors[0].reason).toMatch(/現場名が必要/);
    expect(parseExpenseRow(["2026/11/30", "山田 太郎", "", "燃料費", "", "1,100", "スタッフ立替", "", ""], masters).data?.amount_incl).toBe(1100);
    expect(splitTax(11000)).toEqual({ excl: 10000, tax: 1000 });
    expect(splitTax(1015)).toEqual({ excl: 923, tax: 92 });
  });
  it("内容ハッシュはキーの順番に依存しない", () => {
    expect(hashContent({ a: 1, b: "x" })).toBe(hashContent({ b: "x", a: 1 }));
  });
});
