import { describe, it, expect } from "vitest";
import { calcInvoice, divRound, parseQuantity, formatQuantity, lineAmount, parseYen } from "@/lib/money";

describe("添付請求書の計算テスト（第31章）", () => {
  it("税抜小計 73,015円・消費税 7,302円・税込 80,317円（四捨五入）", () => {
    const t = calcInvoice(
      [
        { quantityX1000: 1000, unitPrice: 18000, taxCategory: "T10" },
        { quantityX1000: 1000, unitPrice: 1015, taxCategory: "T10" },
        { quantityX1000: 3000, unitPrice: 18000, taxCategory: "T10" },
      ],
      { rounding: "ROUND" },
    );
    expect(t.lineAmounts).toEqual([18000, 1015, 54000]);
    expect(t.subtotal).toBe(73015);
    expect(t.taxTotal).toBe(7302);
    expect(t.total).toBe(80317);
  });
  it("切り捨て・切り上げ", () => {
    const lines = [{ quantityX1000: 1000, unitPrice: 73015, taxCategory: "T10" }];
    expect(calcInvoice(lines, { rounding: "FLOOR" }).taxTotal).toBe(7301);
    expect(calcInvoice(lines, { rounding: "CEIL" }).taxTotal).toBe(7302);
  });
});

describe("税率別計算", () => {
  it("10%・8%・非課税を税率ごとに1回だけ端数処理する", () => {
    const t = calcInvoice([
      { quantityX1000: 1000, unitPrice: 105, taxCategory: "T10" },
      { quantityX1000: 1000, unitPrice: 104, taxCategory: "T10" }, // 209 → 20.9 → 21（行ごとなら 11+10=21）
      { quantityX1000: 1000, unitPrice: 1055, taxCategory: "T8" }, // 84.4 → 84
      { quantityX1000: 1000, unitPrice: 500, taxCategory: "EXEMPT" },
    ]);
    const t10 = t.breakdown.find((b) => b.taxCategory === "T10")!;
    const t8 = t.breakdown.find((b) => b.taxCategory === "T8")!;
    expect(t10.base).toBe(209);
    expect(t10.tax).toBe(21);
    expect(t8.tax).toBe(84);
    expect(t.total).toBe(209 + 21 + 1055 + 84 + 500);
  });
  it("値引きは同じ税率の対象額から差し引く", () => {
    const t = calcInvoice([
      { quantityX1000: 1000, unitPrice: 100000, taxCategory: "T10" },
      { quantityX1000: 1000, unitPrice: 5000, taxCategory: "T10", isDiscount: true },
    ]);
    expect(t.subtotal).toBe(100000);
    expect(t.discountTotal).toBe(5000);
    expect(t.breakdown[0].base).toBe(95000);
    expect(t.taxTotal).toBe(9500);
    expect(t.total).toBe(104500);
  });
  it("税込入力：税込額から税を逆算する", () => {
    const t = calcInvoice([{ quantityX1000: 1000, unitPrice: 11000, taxCategory: "T10" }], { priceMode: "INCLUSIVE" });
    expect(t.taxTotal).toBe(1000);
    expect(t.total).toBe(11000);
    expect(t.breakdown[0].base).toBe(10000);
  });
});

describe("数量・金額の変換", () => {
  it("0.5人工の計算（浮動小数点を使わない）", () => {
    expect(parseQuantity("0.5")).toBe(500);
    expect(parseQuantity("１．５")).toBe(1500);
    expect(lineAmount(500, 18000)).toBe(9000);
    expect(lineAmount(1500, 18333)).toBe(27500); // 27499.5 → 27500
    expect(formatQuantity(1500)).toBe("1.5");
    expect(formatQuantity(2000)).toBe("2");
  });
  it("0.1 + 0.2 のような誤差が出ない", () => {
    expect(lineAmount(100, 10) + lineAmount(200, 10)).toBe(3);
  });
  it("不正な入力を拒否する", () => {
    expect(() => parseQuantity("abc")).toThrow();
    expect(() => parseQuantity("1.2345")).toThrow();
    expect(() => parseYen("12a")).toThrow();
    expect(parseYen("¥18,000")).toBe(18000);
  });
  it("divRound", () => {
    expect(divRound(5, 2, "ROUND")).toBe(3);
    expect(divRound(-5, 2, "ROUND")).toBe(-3);
    expect(divRound(5, 2, "FLOOR")).toBe(2);
    expect(divRound(5, 2, "CEIL")).toBe(3);
  });
});
