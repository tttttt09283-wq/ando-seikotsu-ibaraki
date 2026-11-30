import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, Field, Input, Alert, TableWrap, Badge } from "@/components/ui";
import { ActionForm, SubmitButton, ConfirmAction } from "@/components/client";
import { dt, dstr } from "@/lib/format";
import { sheetsMode } from "@/lib/sheets/sync";
import { loadServiceAccount } from "@/lib/sheets/client";
import * as A from "@/app/actions";

export const dynamic = "force-dynamic";
const ST: Record<string, [string, "green" | "orange" | "red" | "gray"]> = { success: ["成功", "green"], partial: ["一部エラー", "orange"], failed: ["失敗", "red"], skipped: ["スキップ", "gray"], running: ["実行中", "gray"] };

export default async function SyncPage() {
  const d = await withUser(async (tx, u) => {
    const [conn] = await tx`select * from sheet_connections limit 1`;
    const logs = await tx`select * from sheet_sync_logs order by started_at desc limit 30`;
    const errors = await tx`select * from sheet_sync_errors where not resolved order by tab, row_number limit 200`;
    const [{ conflicts }] = await tx`select count(*)::int as conflicts from sync_conflicts where status = 'open'`;
    const last = logs.find((l) => l.trigger !== "push" && l.status !== "skipped");
    return { conn, logs, errors, conflicts, last, isAdmin: u.role === "admin" };
  });
  const sa = loadServiceAccount();
  const mode = sheetsMode();
  const c = d.conn;
  return (
    <div className="space-y-5">
      <PageHeader title="スプレッドシート連携" description="現場スタッフが入力する「ATF FIELD 現場管理」スプレッドシートから、日報・経費を自動で取り込みます。" />
      {mode === "mock" && <Alert tone="orange">いまはテスト用のモック（data/mock-sheet.json）に接続しています。本物の Google スプレッドシートにつなぐには、設定手順書に沿って環境変数 SHEETS_MODE=google と GOOGLE_SERVICE_ACCOUNT_JSON を設定してください。</Alert>}
      {mode === "google" && !sa && <Alert tone="red">Google の認証情報（サービスアカウント）が設定されていません。設定手順書「Google Cloud の設定」を行ってください。</Alert>}
      {mode === "google" && sa && <Alert>スプレッドシートの「共有」で、次のアドレスを「編集者」として追加してください：<b className="select-all">{sa.client_email}</b></Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="接続状態" value={!c ? "未設定" : c.status === "ok" ? "接続OK" : c.status === "error" ? "エラー" : "未確認"} tone={c?.status === "ok" ? "green" : c?.status === "error" ? "red" : "orange"} />
        <Stat label="最終同期" value={<span className="text-base">{dt(c?.last_sync_at)}</span>} />
        <Stat label="次回同期予定" value={<span className="text-base">{c?.auto_sync ? dt(c?.next_sync_at) : "自動同期OFF"}</span>} />
        <Stat label="新規取得（前回）" value={`${d.last?.new_count ?? 0}件`} />
        <Stat label="更新（前回）" value={`${d.last?.updated_count ?? 0}件`} />
        <Stat label="エラー" value={`${d.errors.length}件`} tone={d.errors.length ? "red" : undefined} href="#errors" />
        <Stat label="確認が必要な変更" value={`${d.conflicts}件`} tone={d.conflicts ? "red" : undefined} href="/conflicts" />
      </div>
      {c?.last_error && <Alert tone="red"><b>前回のエラー：</b>{c.last_error}</Alert>}
      <Card title="操作">
        <div className="flex flex-wrap gap-2">
          <ActionForm action={A.syncNowAction}><SubmitButton size="lg" pendingText="取得中…">今すぐ更新</SubmitButton></ActionForm>
          <ActionForm action={A.testConnectionAction}><SubmitButton size="lg" variant="secondary" pendingText="確認中…">接続テスト</SubmitButton></ActionForm>
          <ActionForm action={A.pushMastersAction}><SubmitButton size="lg" variant="secondary">スタッフ・現場一覧を現場シートに反映</SubmitButton></ActionForm>
          <ActionForm action={A.pushSchedulesAction}><SubmitButton size="lg" variant="secondary">現場予定を現場シートに反映</SubmitButton></ActionForm>
          {c && d.isAdmin && <ConfirmAction action={A.toggleAutoSyncAction} fields={{ on: c.auto_sync ? "0" : "1" }} label={c.auto_sync ? "自動同期をOFFにする" : "自動同期をONにする"} title="自動同期の切り替え" body={c.auto_sync ? "自動同期を止めます。「今すぐ更新」を押したときだけ取り込みます。" : `${c.interval_minutes}分ごとに自動で取り込みます。`} size="lg" />}
        </div>
        <p className="mt-2 text-sm text-slate-600">現場シートに書き込むのは、スタッフ名・現場名・工種・経費科目・現場予定だけです。給与・単価・売上・利益は書き込みません。</p>
      </Card>
      {d.isAdmin && (
        <Card title={c ? "接続設定" : "最初の設定"}>
          <ActionForm action={A.saveConnectionAction} className="grid gap-4 md:grid-cols-2">
            <Field label="現場スプレッドシートのURL" required hint="ブラウザでスプレッドシートを開き、上のアドレス欄のURLをそのまま貼り付けてください" className="md:col-span-2"><Input name="url" defaultValue={c?.spreadsheet_url} placeholder="https://docs.google.com/spreadsheets/d/…/edit" required /></Field>
            <Field label="作業日報のタブ名"><Input name="report_tab" defaultValue={c?.report_tab ?? "作業日報"} /></Field>
            <Field label="経費入力のタブ名"><Input name="expense_tab" defaultValue={c?.expense_tab ?? "経費入力"} /></Field>
            <Field label="現場予定のタブ名"><Input name="schedule_tab" defaultValue={c?.schedule_tab ?? "現場予定"} /></Field>
            <Field label="管理開始日" hint="この日より前の日報・経費は取り込みません"><Input type="date" name="start_date" defaultValue={c ? dstr(c.start_date) : "2026-11-01"} /></Field>
            <Field label="自動同期の間隔（分）" hint="5分以上"><Input type="number" name="interval" min={5} max={1440} defaultValue={c?.interval_minutes ?? 5} /></Field>
            <label className="flex items-center gap-2 font-bold"><input type="checkbox" name="auto_sync" defaultChecked={c?.auto_sync ?? true} className="h-5 w-5" />自動同期を使う</label>
            <div className="md:col-span-2"><SubmitButton size="lg">保存する</SubmitButton></div>
          </ActionForm>
        </Card>
      )}
      <div id="errors">
        <Card title={`エラーになった行（${d.errors.length}件）`}>
          {!d.errors.length ? <p className="text-emerald-700">エラーはありません。</p> : (
            <>
              <p className="mb-2 text-sm text-slate-600">エラーの行は取り込まれていません（正常な行は取り込み済み）。現場シートを直すと、次の同期で自動で取り込まれます。</p>
              <TableWrap><table className="data"><thead><tr><th>タブ</th><th>行</th><th>理由</th><th>直し方</th><th>入力内容</th></tr></thead><tbody>
                {d.errors.map((e) => <tr key={e.id}><td>{e.tab}</td><td className="num">{e.row_number}行目</td><td className="font-bold text-red-700">{e.reason}</td><td>{e.fix}</td><td className="max-w-xs truncate text-xs text-slate-500">{(e.raw as string[]).filter(Boolean).join(" / ")}</td></tr>)}
              </tbody></table></TableWrap>
            </>
          )}
        </Card>
      </div>
      <Card title="同期の履歴">
        <TableWrap><table className="data"><thead><tr><th>開始</th><th>種類</th><th>結果</th><th className="num">新規</th><th className="num">更新</th><th className="num">エラー</th><th className="num">確認</th><th className="num">試行</th><th>内容</th></tr></thead><tbody>
          {d.logs.map((l) => <tr key={l.id}><td>{dt(l.started_at)}</td><td>{{ auto: "自動", manual: "手動", push: "本部→現場" }[l.trigger as string]}</td><td><Badge tone={ST[l.status][1]}>{ST[l.status][0]}</Badge></td><td className="num">{l.new_count}</td><td className="num">{l.updated_count}</td><td className="num">{l.error_count}</td><td className="num">{l.conflict_count + l.missing_count}</td><td className="num">{l.attempts}</td><td className="text-sm">{l.message}</td></tr>)}
        </tbody></table></TableWrap>
      </Card>
    </div>
  );
}
