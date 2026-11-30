// 実行環境の設定（データ保存場所など）。実データはすべて data/ 以下（Git管理外）に置く。
import path from "node:path";
import os from "node:os";

export function dataDir(): string {
  return path.resolve(process.env.ATF_DATA_DIR || path.join(process.cwd(), "data"));
}
export function assetsDir(): string {
  return path.join(dataDir(), "assets");
}
/** SQLite データベースファイルの場所（DATABASE_URL の file: から求める） */
export function dbFilePath(): string {
  const url = process.env.DATABASE_URL || "file:../data/atf.db";
  const p = url.replace(/^file:/, "").split("?")[0];
  // Prisma の相対パスは schema.prisma のあるフォルダ（prisma/）からの相対
  return path.isAbsolute(p) ? p : path.resolve(process.cwd(), "prisma", p);
}
export function isDemo(): boolean {
  return process.env.ATF_DEMO === "1";
}
export function defaultRootDir(): string {
  return path.join(os.homedir(), isDemo() ? "ATFサービス_業務管理_デモ" : "ATFサービス_業務管理");
}
