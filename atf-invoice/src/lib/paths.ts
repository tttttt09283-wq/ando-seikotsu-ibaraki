// ファイル名・保存先の安全な組み立て（禁止文字の置換・パストラバーサル防止）
import path from "node:path";

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const RESERVED_WIN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** ファイル名・フォルダ名に使えない文字を「_」に置き換える */
export function sanitizeName(name: string, fallback = "名称未設定"): string {
  let s = (name ?? "").normalize("NFC").replace(FORBIDDEN, "_").replace(/\s+/g, " ").trim();
  s = s.replace(/^\.+/, "").replace(/[. ]+$/, "");
  if (!s || s === "." || s === "..") s = fallback;
  if (RESERVED_WIN.test(s)) s = "_" + s;
  // 長すぎる名前を切り詰める（多くのOSは255バイトまで）
  while (Buffer.byteLength(s, "utf8") > 120) s = s.slice(0, -1);
  return s;
}

/** root の中に収まる絶対パスを作る。外に出る場合はエラー。 */
export function safeJoin(root: string, ...segments: string[]): string {
  if (!root || !path.isAbsolute(root)) throw new Error("保存先フォルダが正しく設定されていません（絶対パスで指定してください）");
  const base = path.resolve(root);
  const target = path.resolve(base, ...segments);
  const rel = path.relative(base, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("保存先がフォルダの外を指しています");
  return target;
}

/** 渡されたパスが root の中にあるか（ダウンロード時の確認用） */
export function isInside(root: string, p: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(p));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** 請求書PDFのファイル名：YYYYMMDD_取引先名_請求書番号(_vN).pdf */
export function invoicePdfName(issueDate: string, customerName: string, invoiceNumber: string, version: number): string {
  const d = issueDate.replace(/-/g, "");
  const v = version > 1 ? `_v${version}` : "";
  return `${d}_${sanitizeName(customerName)}_${sanitizeName(invoiceNumber)}${v}.pdf`;
}

/** 請求書の保存フォルダ：請求書/YYYY年/M月/取引先名 */
export function invoiceFolderSegments(issueDate: string, customerName: string): string[] {
  const [y, m] = issueDate.split("-").map(Number);
  return ["請求書", `${y}年`, `${m}月`, sanitizeName(customerName)];
}

export function bankCsvFolderSegments(yearMonth: string): string[] {
  const [y, m] = yearMonth.split("-").map(Number);
  return ["銀行明細", `${y}年`, `${m}月`];
}

/** ルート配下の標準フォルダ構成 */
export const STANDARD_FOLDERS = ["請求書", "銀行明細", "入金管理表", "売上集計", "帳票", "バックアップ"];

/** クラウド同期フォルダらしいパスかどうか（稼働中DBの配置チェック用） */
export function looksLikeCloudSync(p: string): boolean {
  return /(Google ?Drive|GoogleDrive|My Drive|マイドライブ|iCloud|Mobile Documents|CloudStorage|OneDrive|Dropbox|Box Sync)/i.test(p);
}
