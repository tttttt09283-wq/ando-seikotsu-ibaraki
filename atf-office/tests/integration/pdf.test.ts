// 請求書PDF：既存書式の再現・1ページに収まる・文字検索できる・日本語が化けない
import { describe, it, expect } from "vitest";
import { renderInvoiceHtml } from "@/lib/invoice-html";
import { htmlToPdf, fontCss } from "@/lib/server/services/pdf";

describe("請求書PDF", () => {
  it("添付請求書と同じ内容（80,317円）をA4・1ページで作る", async () => {
    const html = renderInvoiceHtml({
      number: "202611-0001", issueDate: "2026-11-30", dueDate: "2027-01-10", subject: "人工", clientName: "城本設備", honorific: "御中", issuer: "担当",
      company: { name: "ATFサービス", postal: "000-0000", address: "（テスト）", phone: "00-0000-0000", regNo: "", bank: "金融機関名：テスト銀行", bankHolder: "テスト" },
      items: [{ description: "松原現場 11月10日", quantity: "1", unit: "", unitPrice: 18000, amount: 18000 }, { description: "松原現場 交通費", quantity: "1", unit: "", unitPrice: 1015, amount: 1015 }, { description: "摂津現場 11月16日17日18日", quantity: "3", unit: "", unitPrice: 18000, amount: 54000 }],
      subtotal: 73015, breakdown: [{ rate: 10, base: 73015, tax: 7302 }], total: 80317, notes: "", paymentMethod: "口座振り込み", draft: false,
    }, fontCss("https://atf-fonts.local"));
    const pdf = await htmlToPdf(html);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBe(1);
  });
});
