import { dailyBackupIfNeeded } from "./lib/services/backup";

export function startScheduler() {
  if (process.env.ATF_DISABLE_AUTO_BACKUP === "1") return;
  const run = () => dailyBackupIfNeeded().catch((e) => console.error("[自動バックアップ] 失敗:", e?.message ?? e));
  setTimeout(run, 30_000);
  setInterval(run, 30 * 60_000);
}
