// コマンドからの手動バックアップ（アプリ停止中でも実行できる）
async function main() {
  const { createBackup } = await import("../src/lib/services/backup");
  const r = await createBackup("MANUAL");
  console.log(`バックアップを作成しました：${r.path}`);
  if (r.missing.length) console.log(`見つからなかったファイル：${r.missing.length}件（ZIPに含まれていません）`);
  process.exit(0);
}
main().catch((e) => { console.error("バックアップに失敗しました：", e.message); process.exit(1); });
