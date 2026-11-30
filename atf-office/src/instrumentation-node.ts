// 内部スケジューラー：SYNC_SCHEDULER=internal のとき、このサーバーの中で1分ごとに「期限が来た同期」を実行する。
// （サーバーレス環境では動き続けないので、Supabase Cron から /api/cron/sync を呼ぶ）
export function startScheduler() {
  if (process.env.SYNC_SCHEDULER !== "internal") return;
  const tick = async () => {
    try {
      const { runDueSyncs } = await import("./lib/sheets/sync");
      await runDueSyncs();
    } catch (e) {
      console.error("[自動同期] 失敗:", (e as Error).message);
    }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000);
}
