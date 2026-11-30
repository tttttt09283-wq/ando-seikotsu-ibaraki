// 入金状況の判定（画面ごとに計算がずれないよう、ここだけで判定する）
import { diffDays } from "./dates";

export type PayStatus = "UNPAID" | "PARTIAL" | "PAID" | "OVERPAID";

export const PAY_STATUS_LABEL: Record<PayStatus, string> = {
  UNPAID: "未入金",
  PARTIAL: "一部入金",
  PAID: "入金済み",
  OVERPAID: "過入金",
};

export interface InvoiceBalanceInput {
  total: number;
  status: string; // DRAFT | ISSUING | ISSUED | CANCELLED
  dueDate: string | null;
  allocations: { amount: number; status: string }[];
  adjustments: { amount: number; status: string }[];
}

export interface InvoiceBalance {
  billed: number;
  paid: number;
  adjusted: number;
  pendingAdjust: number;
  outstanding: number;
  payStatus: PayStatus;
  overdue: boolean;
  overdueDays: number;
  agingBucket: AgingBucket | null;
}

export type AgingBucket = "BEFORE_DUE" | "D1_30" | "D31_60" | "D61_90" | "D91_PLUS";
export const AGING_LABEL: Record<AgingBucket, string> = {
  BEFORE_DUE: "期限前",
  D1_30: "期限超過1〜30日",
  D31_60: "期限超過31〜60日",
  D61_90: "期限超過61〜90日",
  D91_PLUS: "期限超過91日以上",
};

/** 未入金残高 = 請求額 − 入金充当額 − 承認済み調整額 */
export function invoiceBalance(inv: InvoiceBalanceInput, today: string): InvoiceBalance {
  const paid = inv.allocations.filter((a) => a.status === "ACTIVE").reduce((s, a) => s + a.amount, 0);
  const adjusted = inv.adjustments.filter((a) => a.status === "APPROVED").reduce((s, a) => s + a.amount, 0);
  const pendingAdjust = inv.adjustments.filter((a) => a.status === "PENDING").reduce((s, a) => s + a.amount, 0);
  const counted = inv.status === "ISSUED" || inv.status === "ISSUING";
  const billed = counted ? inv.total : 0;
  const outstanding = counted ? inv.total - paid - adjusted : 0;
  let payStatus: PayStatus;
  if (outstanding < 0) payStatus = "OVERPAID";
  else if (outstanding === 0 && counted) payStatus = "PAID";
  else if (paid > 0 || adjusted > 0) payStatus = "PARTIAL";
  else payStatus = "UNPAID";
  if (!counted) payStatus = paid > 0 ? "OVERPAID" : "UNPAID";
  let overdue = false;
  let overdueDays = 0;
  let agingBucket: AgingBucket | null = null;
  if (counted && outstanding > 0 && inv.dueDate) {
    overdueDays = diffDays(inv.dueDate, today);
    overdue = overdueDays > 0;
    agingBucket = !overdue
      ? "BEFORE_DUE"
      : overdueDays <= 30
        ? "D1_30"
        : overdueDays <= 60
          ? "D31_60"
          : overdueDays <= 90
            ? "D61_90"
            : "D91_PLUS";
    if (!overdue) overdueDays = 0;
  }
  return { billed, paid, adjusted, pendingAdjust, outstanding, payStatus, overdue, overdueDays, agingBucket };
}

/** 画面の色と文字（色だけに頼らず文字も出す） */
export function statusTone(b: Pick<InvoiceBalance, "payStatus" | "overdue">, invoiceStatus: string): {
  label: string;
  tone: "green" | "orange" | "yellow" | "red" | "gray" | "blue";
} {
  if (invoiceStatus === "CANCELLED") return { label: "取消", tone: "gray" };
  if (invoiceStatus === "DRAFT") return { label: "下書き", tone: "gray" };
  if (invoiceStatus === "ISSUING") return { label: "発行処理中（PDF未完了）", tone: "red" };
  if (b.overdue) return { label: `期限超過・${PAY_STATUS_LABEL[b.payStatus]}`, tone: "red" };
  switch (b.payStatus) {
    case "PAID":
      return { label: "入金済み", tone: "green" };
    case "PARTIAL":
      return { label: "一部入金", tone: "yellow" };
    case "OVERPAID":
      return { label: "過入金", tone: "blue" };
    default:
      return { label: "未入金", tone: "orange" };
  }
}
