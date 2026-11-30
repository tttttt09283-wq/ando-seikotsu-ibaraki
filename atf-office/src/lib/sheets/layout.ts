// 現場スプレッドシート（ATF FIELD 現場管理）の列構成。apps-script/Code.gs と必ず同じにする。
// 1行目は見出し、2行目からデータ。レコードID・作成日時・更新日時は保護・非表示の列。

export const REPORT_COLS = ["作業日", "氏名", "現場名", "工種", "人工数", "残業時間", "作業内容", "備考", "レコードID", "作成日時", "更新日時"] as const;
export const EXPENSE_COLS = ["利用日", "氏名", "現場名", "経費科目", "支払先", "金額（税込）", "支払方法", "領収書URL", "備考", "レコードID", "作成日時", "更新日時"] as const;
export const SCHEDULE_COLS = ["作業日", "現場名", "集合時間", "現場住所", "担当スタッフ", "作業内容", "注意事項", "レコードID"] as const;
export const MASTER_COLS = ["スタッフ名", "現場名", "工種", "経費科目", "支払方法", "人工数"] as const;

export const REPORT_ID_COL = REPORT_COLS.indexOf("レコードID"); // 8 → I列
export const EXPENSE_ID_COL = EXPENSE_COLS.indexOf("レコードID"); // 9 → J列

export const PAYMENT_METHODS: Record<string, string> = {
  会社現金: "company_cash",
  会社カード: "company_card",
  銀行振込: "bank_transfer",
  スタッフ立替: "staff_advance",
  その他: "other",
};
export const PAYMENT_METHOD_LABEL: Record<string, string> = Object.fromEntries(Object.entries(PAYMENT_METHODS).map(([k, v]) => [v, k]));
export const MANDAY_CHOICES = ["0.5", "1", "1.5", "2"];

export function colLetter(i: number): string {
  let s = "";
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}
export const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;
export function dataRange(tab: string, cols: readonly string[]) {
  return `${q(tab)}!A2:${colLetter(cols.length - 1)}`;
}

/** スプレッドシートURLから内部IDを取り出す（利用者にIDを入力させない） */
export function spreadsheetIdFromUrl(url: string): string | null {
  const m = String(url).trim().match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{30,}$/.test(String(url).trim())) return String(url).trim();
  return null;
}
