import { prisma } from "@/lib/db";
import { getSettings, backupDir } from "@/lib/services/settings";
import { listBackups, lastBackup } from "@/lib/services/backup";
import { PageHeader, Card, Alert, TableWrap, Badge } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { BackupKeepForm } from "@/components/settings-forms";
import { RestorePanel } from "@/components/restore-panel";
import { nowJSTString } from "@/lib/dates";
import { backupAction, openFolderAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function BackupPage() {
  const s = await getSettings();
  const dir = await backupDir();
  const list = await listBackups();
  const last = await lastBackup();
  const logs = await prisma.backupLog.findMany({ orderBy: { id: "desc" }, take: 30 });
  return (
    <div className="space-y-4">
      <PageHeader title="バックアップ・復元" description={<>最終バックアップ：{last ? nowJSTString(last.createdAt) : <b className="text-red-700">未実施</b>}　保存先：<span className="break-all">{dir}</span></>} />
      <Alert tone="orange">自動バックアップは、アプリを起動している間だけ1日1回実行されます（アプリを止めている間は実行されません）。大切な作業のあとは「今すぐバックアップ」を押してください。</Alert>
      <Card title="手動バックアップ">
        <p className="mb-3 text-sm text-slate-600">データベース（整合性を保った方法でコピー）・請求書PDF・銀行CSV原本・角印・ロゴ・設定・操作履歴をZIPファイルにまとめます。</p>
        <div className="flex flex-wrap gap-2">
          <ActionForm action={backupAction}><SubmitButton size="lg" pendingText="バックアップ中…">今すぐバックアップ</SubmitButton></ActionForm>
          <ActionForm action={openFolderAction}><input type="hidden" name="path" value={dir} /><SubmitButton variant="secondary" size="lg">バックアップフォルダを開く</SubmitButton></ActionForm>
        </div>
      </Card>
      <Card title="残す世代">
        <BackupKeepForm s={s} />
        <p className="mt-2 text-xs text-slate-500">古い自動バックアップのZIPだけを整理します。手動バックアップ・復元前バックアップ、発行済み請求書PDF・銀行CSV原本は削除しません。</p>
      </Card>
      <Card title="復元"><RestorePanel backups={list.map((b) => ({ name: b.name, date: b.date, time: b.time, kind: b.kind, size: b.size }))} /></Card>
      <Card title="バックアップの記録">
        <TableWrap>
          <table className="data">
            <thead><tr><th>日時</th><th>種類</th><th>結果</th><th>ファイル・内容</th></tr></thead>
            <tbody>{logs.map((l) => <tr key={l.id}><td className="whitespace-nowrap">{nowJSTString(l.createdAt)}</td><td>{({ MANUAL: "手動", AUTO: "自動", PRE_RESTORE: "復元前", RESTORE: "復元" } as Record<string, string>)[l.kind] ?? l.kind}</td><td>{l.status === "OK" ? <Badge tone="green">成功</Badge> : l.status === "PRUNED" ? <Badge>整理済み</Badge> : <Badge tone="red">失敗</Badge>}</td><td className="break-all text-xs">{l.path}{l.error && <div className="text-red-700">{l.error}</div>}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      </Card>
    </div>
  );
}
