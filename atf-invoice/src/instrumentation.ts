// アプリ稼働中の日次バックアップ（アプリが止まっている間は実行されません）
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("./instrumentation-node");
    startScheduler();
  }
}
