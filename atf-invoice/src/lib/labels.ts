export const SITE_STATUS: Record<string, string> = { PLANNED: "予定", ACTIVE: "稼働中", PAUSED: "一時停止", DONE: "完了", BILLED: "請求完了" };
export const BILLING_STATUS: Record<string, string> = { UNBILLED: "未請求", IN_DRAFT: "請求書作成中", BILLED: "請求済み" };
export const ISSUE_STATUS: Record<string, string> = { DRAFT: "下書き", ISSUING: "発行処理中", ISSUED: "発行済み", CANCELLED: "取消" };
export const SEND_METHOD: Record<string, string> = { LINE: "LINE", EMAIL: "メール", POST: "郵送", HAND: "手渡し", OTHER: "その他" };
export const PAY_METHOD: Record<string, string> = { BANK: "銀行振込", CASH: "現金", OTHER: "その他" };
export const ADJ_TYPE: Record<string, string> = { TRANSFER_FEE: "振込手数料", DISCOUNT: "値引き", WRITE_OFF: "貸倒れ・回収不能", OTHER: "その他" };
export const ADJ_STATUS: Record<string, string> = { PENDING: "確認待ち", APPROVED: "承認済み", REJECTED: "却下", CANCELLED: "取消" };
export const UNITS = ["人工", "日", "時間", "式", "個", "回", "m", "その他"];
