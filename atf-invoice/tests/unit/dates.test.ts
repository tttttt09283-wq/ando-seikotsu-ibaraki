import { describe, it, expect } from "vitest";
import { calcDueDate, closingDateFor, closingPeriod, adjustForHoliday, todayJST, isBankHoliday } from "@/lib/dates";

describe("支払期限の自動計算", () => {
  it("月末締め・翌月末払い", () => {
    expect(calcDueDate("2026-11-30", { closingDay: 31, payMonths: 1, payDay: 31 })).toBe("2026-12-31");
    expect(calcDueDate("2026-01-15", { closingDay: 31, payMonths: 1, payDay: 31 })).toBe("2026-02-28");
  });
  it("月末締め・翌々月10日払い", () => {
    expect(calcDueDate("2026-11-30", { closingDay: 31, payMonths: 2, payDay: 10 })).toBe("2027-01-10");
  });
  it("20日締め・翌月20日払い（21日以降は翌月締め）", () => {
    expect(calcDueDate("2026-11-20", { closingDay: 20, payMonths: 1, payDay: 20 })).toBe("2026-12-20");
    expect(calcDueDate("2026-11-21", { closingDay: 20, payMonths: 1, payDay: 20 })).toBe("2027-01-20");
  });
  it("15日締め・当月末払い", () => {
    expect(calcDueDate("2026-11-10", { closingDay: 15, payMonths: 0, payDay: 31 })).toBe("2026-11-30");
  });
  it("休日の扱い（前営業日・翌営業日・変更なし）", () => {
    // 2027-01-10 は日曜、01-11 は成人の日
    expect(adjustForHoliday("2027-01-10", "NONE")).toBe("2027-01-10");
    expect(adjustForHoliday("2027-01-10", "BEFORE")).toBe("2027-01-08");
    expect(adjustForHoliday("2027-01-10", "AFTER")).toBe("2027-01-12");
    expect(isBankHoliday("2026-12-31")).toBe(true);
  });
  it("締め期間", () => {
    expect(closingDateFor("2026-11-21", 20)).toBe("2026-12-20");
    expect(closingPeriod("2026-11-20", 20)).toEqual({ start: "2026-10-21", end: "2026-11-20" });
    expect(closingPeriod("2026-11-30", 31)).toEqual({ start: "2026-11-01", end: "2026-11-30" });
  });
  it("日本時間で今日を求める", () => {
    expect(todayJST(new Date("2026-11-30T15:30:00Z"))).toBe("2026-12-01");
    expect(todayJST(new Date("2026-11-30T14:59:00Z"))).toBe("2026-11-30");
  });
});
