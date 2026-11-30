// 統合テスト用：一時フォルダに専用データベースを作る（実データには触れない）
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function setupTestEnv(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `atf-${name}-`));
  process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  process.env.ATF_DATA_DIR = path.join(dir, "data");
  execSync("npx prisma migrate deploy", { env: process.env, stdio: "pipe" });
  return dir;
}
