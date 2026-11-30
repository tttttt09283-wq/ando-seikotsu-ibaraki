import { describe, it, expect } from "vitest";
import { invoiceBalance } from "@/lib/payment-status";
import { sanitizeName, safeJoin, invoicePdfName, invoiceFolderSegments, looksLikeCloudSync } from "@/lib/paths";
import { formatInvoiceNumber, sequenceScope } from "@/lib/numbering";
import { toCsv, neutralize } from "@/lib/csv-export";
import { aggregateWorkLogs, workLogTotal, formatWorkDates } from "@/lib/worklog-calc";

const base = { total: 80317, status: "ISSUED", dueDate: "2026-12-31", adjustments: [] as { amount: number; status: string }[] };

describe("入金状況の判定", () => {
  it("未入金・一部・入金済み・過入金・期限超過", () => {
    expect(invoiceBalance({ ...base, allocations: [] }, "2026-12-01").payStatus).toBe("UNPAID");
    const p = invoiceBalance({ ...base, allocations: [{ amount: 30000, status: "ACTIVE" }] }, "2026-12-01");
    expect(p.payStatus).toBe("PARTIAL");
    expect(p.outstanding).toBe(50317);
    expect(invoiceBalance({ ...base, allocations: [{ amount: 30000, status: "ACTIVE" }, { amount: 50317, status: "ACTIVE" }] }, "2026-12-01").payStatus).toBe("PAID");
    expect(invoiceBalance({ ...base, allocations: [{ amount: 90000, status: "ACTIVE" }] }, "2026-12-01").payStatus).toBe("OVERPAID");
    const od = invoiceBalance({ ...base, allocations: [] }, "2027-02-15");
    expect(od.overdue).toBe(true);
    expect(od.overdueDays).toBe(46);
    expect(od.agingBucket).toBe("D31_60");
    expect(invoiceBalance({ ...base, allocations: [{ amount: 80317, status: "CANCELLED" }] }, "2026-12-01").payStatus).toBe("UNPAID");
  });
  it("振込手数料の差額は承認するまで入金済みにしない", () => {
    const pending = invoiceBalance({ ...base, allocations: [{ amount: 79987, status: "ACTIVE" }], adjustments: [{ amount: 330, status: "PENDING" }] }, "2026-12-01");
    expect(pending.payStatus).toBe("PARTIAL");
    expect(pending.outstanding).toBe(330);
    const approved = invoiceBalance({ ...base, allocations: [{ amount: 79987, status: "ACTIVE" }], adjustments: [{ amount: 330, status: "APPROVED" }] }, "2026-12-01");
    expect(approved.payStatus).toBe("PAID");
  });
  it("取消・下書きは請求額に数えない", () => {
    expect(invoiceBalance({ ...base, status: "CANCELLED", allocations: [] }, "2026-12-01").billed).toBe(0);
  });
});

describe("ファイル名とフォルダ", () => {
  it("命名規則と禁止文字", () => {
    expect(invoicePdfName("2026-11-30", "城本設備", "INV-202611-0001", 1)).toBe("20261130_城本設備_INV-202611-0001.pdf");
    expect(invoicePdfName("2026-11-30", "城本設備", "INV-202611-0001", 2)).toBe("20261130_城本設備_INV-202611-0001_v2.pdf");
    expect(sanitizeName('A/B:C*?"<>|')).toBe("A_B_C______");
    expect(sanitizeName("..")).toBe("名称未設定");
    expect(invoiceFolderSegments("2026-11-30", "../../etc")).toEqual(["請求書", "2026年", "11月", "_.._etc"]);
  });
  it("パストラバーサル防止", () => {
    expect(() => safeJoin("/tmp/root", "../etc/passwd")).toThrow();
    expect(() => safeJoin("relative", "a")).toThrow();
    expect(safeJoin("/tmp/root", "請求書", "a.pdf")).toBe("/tmp/root/請求書/a.pdf");
  });
  it("クラウド同期フォルダの判定", () => {
    expect(looksLikeCloudSync("/Users/a/Library/CloudStorage/GoogleDrive-x/My Drive/atf.db")).toBe(true);
    expect(looksLikeCloudSync("/Users/a/ATF/data/atf.db")).toBe(false);
  });
});

describe("請求書番号の形式", () => {
  const s = { numberFormat: "YM", numberPrefix: "INV", numberDigits: 4, fiscalStartMonth: 4 };
  it("年月＋連番", () => {
    expect(formatInvoiceNumber("2026-11-30", 1, s)).toBe("INV-202611-0001");
    expect(sequenceScope("2026-11-30", s)).toBe("INV|YM202611");
  });
  it("年度＋連番・通し番号", () => {
    expect(formatInvoiceNumber("2027-03-31", 12, { ...s, numberFormat: "FY" })).toBe("INV-2026-0012");
    expect(formatInvoiceNumber("2027-03-31", 12, { ...s, numberFormat: "SEQ", numberPrefix: "" })).toBe("0012");
  });
});

describe("CSV出力", () => {
  it("BOM付き・CSVインジェクション対策", () => {
    const csv = toCsv(["a", "b"], [["=SUM(A1)", -5], ["x,y", "@cmd"]]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain(",-5");
    expect(csv).toContain('"x,y"');
    expect(neutralize("-1+2")).toBe("'-1+2");
  });
});

describe("日報の集計", () => {
  const logs = [
    { id: 1, workDate: "2026-11-01", siteId: 1, siteName: "A現場", description: "配管工事", manDaysX1000: 1000, unitPrice: 18000, taxCategory: "T10", expenses: [{ kind: "TRANSPORT", label: "", amount: 1015 }] },
    { id: 2, workDate: "2026-11-02", siteId: 1, siteName: "A現場", description: "配管工事", manDaysX1000: 500, unitPrice: 18000, taxCategory: "T10", expenses: [] },
    { id: 3, workDate: "2026-11-05", siteId: 2, siteName: "B現場", description: "設備工事", manDaysX1000: 3000, unitPrice: 18000, taxCategory: "T10", expenses: [] },
  ];
  it("日報の合計 = 人工数×単価＋経費（0.5人工）", () => {
    expect(workLogTotal(logs[0])).toBe(19015);
    expect(workLogTotal(logs[1])).toBe(9000);
  });
  it("どの集計方法でも合計が一致する", () => {
    const expected = logs.reduce((s, l) => s + workLogTotal(l), 0);
    for (const mode of ["PER_LOG", "SITE_PRICE", "SPLIT_EXPENSE", "SITE"] as const) {
      const items = aggregateWorkLogs(logs, mode);
      const sum = items.reduce((s, i) => s + Math.round((i.quantityX1000 * i.unitPrice) / 1000), 0);
      expect(sum, mode).toBe(expected);
    }
    const sp = aggregateWorkLogs(logs, "SITE_PRICE");
    expect(sp[0]).toMatchObject({ siteName: "A現場", quantityX1000: 1500, unitPrice: 18000, workDateText: "11/1・2" });
    expect(sp.find((i) => i.description === "交通費")).toBeTruthy();
  });
  it("作業日のまとめ表示", () => {
    expect(formatWorkDates(["2026-11-05", "2026-11-01", "2026-12-03", "2026-11-01"])).toBe("11/1・5、12/3");
  });
});

import { buildMessage, DEFAULT_REMIND_LINE } from "@/lib/messages";
describe("入金確認依頼文", () => {
  it("取引先名・請求書番号・金額・支払期限を差し込む", () => {
    const m = buildMessage(DEFAULT_REMIND_LINE, { billToName: "城本設備", honorific: "御中", contactName: "", invoiceNumber: "INV-202611-0001", issueDate: "2026-11-30", total: 80317, outstanding: 80317, dueDate: "2026-12-31", periodEnd: "2026-11-30" }, "ATFサービス");
    expect(m).toContain("城本設備 御中");
    expect(m).toContain("ATFサービスです");
    expect(m).toContain("INV-202611-0001");
    expect(m).toContain("¥80,317");
    expect(m).toContain("2026年12月31日");
    expect(m).not.toContain("{{");
  });
});
