// 請求書番号の形式（採番そのものは services/invoices.ts のトランザクション内で行う）
import { fiscalYearOf, parts } from "./dates";

export type NumberFormat = "YM" | "FY" | "SEQ";

export interface NumberingSettings {
  numberFormat: string;
  numberPrefix: string;
  numberDigits: number;
  fiscalStartMonth: number;
}

/** 連番の範囲（この単位ごとに 1 から数える） */
export function sequenceScope(issueDate: string, s: NumberingSettings): string {
  const [y, m] = parts(issueDate);
  const prefix = cleanPrefix(s.numberPrefix);
  if (s.numberFormat === "FY") return `${prefix}|FY${fiscalYearOf(issueDate, s.fiscalStartMonth)}`;
  if (s.numberFormat === "SEQ") return `${prefix}|ALL`;
  return `${prefix}|YM${y}${String(m).padStart(2, "0")}`;
}

export function formatInvoiceNumber(issueDate: string, seq: number, s: NumberingSettings): string {
  const [y, m] = parts(issueDate);
  const prefix = cleanPrefix(s.numberPrefix);
  const digits = Math.min(Math.max(s.numberDigits || 4, 3), 8);
  const n = String(seq).padStart(digits, "0");
  const head = prefix ? `${prefix}-` : "";
  if (s.numberFormat === "FY") return `${head}${fiscalYearOf(issueDate, s.fiscalStartMonth)}-${n}`;
  if (s.numberFormat === "SEQ") return `${head}${n}`;
  return `${head}${y}${String(m).padStart(2, "0")}-${n}`;
}

export function cleanPrefix(p: string): string {
  return (p ?? "").normalize("NFKC").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 10);
}
