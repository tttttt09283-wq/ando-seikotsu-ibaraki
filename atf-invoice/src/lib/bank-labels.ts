// 画面（ブラウザ側）でも使える銀行CSV関連の定数と型
export type BankField =
  | "txDate"
  | "valueDate"
  | "payerName"
  | "description"
  | "deposit"
  | "withdrawal"
  | "balance"
  | "bankTxId"
  | "direction"; // 入払区分（入金/出金）＋金額が1列の場合

export const BANK_FIELD_LABELS: Record<BankField, string> = {
  txDate: "取引日",
  valueDate: "入金日（起算日）",
  payerName: "振込人名",
  description: "摘要",
  deposit: "入金額（預かり金額）",
  withdrawal: "出金額（支払い金額）",
  balance: "残高",
  bankTxId: "銀行取引ID",
  direction: "入払区分",
};

/** 列番号の対応表（-1 = 使わない） */
export type ColumnMapping = Partial<Record<BankField, number>>;

export type MatchKind = "EXACT" | "MULTIPLE" | "AMOUNT_DIFF" | "FEE_DEDUCTED" | "COMBINED" | "NONE";
export const MATCH_LABEL: Record<MatchKind, string> = {
  EXACT: "一致候補",
  MULTIPLE: "複数候補",
  AMOUNT_DIFF: "金額差異あり",
  FEE_DEDUCTED: "振込手数料差引候補",
  COMBINED: "合算入金候補",
  NONE: "照合不可",
};

/** 振込手数料とみなす差額の範囲（円） */
export const FEE_MIN = 100;
export const FEE_MAX = 990;

