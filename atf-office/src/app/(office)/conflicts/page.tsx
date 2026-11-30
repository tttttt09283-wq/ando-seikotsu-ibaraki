import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Empty, Badge, Alert } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { dt } from "@/lib/format";
import { resolveConflictAction } from "@/app/actions";

export const dynamic = "force-dynamic";
const KIND: Record<string, string> = { approved_changed: "承認済みの日報・経費が現場シートで変更されました", locked_changed: "締め済み・請求済み・精算済みのデータが現場シートで変更されました", deleted: "現場シートから行が削除されました", push_conflict: "本部と現場シートで同じ行が同時に変更されました", duplicate_id: "現場シートでレコードIDが重複しています（行のコピー）" };
const LABEL: Record<string, string> = { work_date: "作業日", used_on: "利用日", man_days: "人工数", overtime_hours: "残業時間", description: "作業内容", notes: "備考", payee: "支払先", amount_incl: "金額", payment_method: "支払方法", employee_id: "氏名", project_id: "現場", trade_id: "工種", category_id: "経費科目", receipt_url: "領収書URL" };

export default async function Conflicts() {
  const d = await withUser(async (tx) => {
    const rows = await tx`select * from sync_conflicts where status = 'open' order by created_at`;
    const names = new Map<string, string>();
    for (const r of await tx`select id, name from employees union all select id, sheet_label from projects union all select id, name from trades union all select id, name from expense_categories`) names.set(r.id, r.name);
    const done = await tx`select * from sync_conflicts where status <> 'open' order by resolved_at desc limit 20`;
    return { rows, names, done };
  });
  const show = (k: string, v: unknown) => (typeof v === "string" && d.names.has(v) ? d.names.get(v) : String(v ?? ""));
  return (
    <div className="space-y-4">
      <PageHeader title="確認が必要な変更" description="承認済み・締め済みなどのデータは自動で上書きしません。変更前と変更後を見比べて、どちらにするか選んでください。" />
      {!d.rows.length ? <Empty title="確認が必要な変更はありません" /> : d.rows.map((c) => {
        const before = (c.before ?? {}) as Record<string, unknown>;
        const after = (c.after ?? {}) as Record<string, unknown>;
        const keys = Object.keys(LABEL).filter((k) => k in before || k in after);
        const diff = keys.filter((k) => String(before[k] ?? "") !== String(after[k] ?? ""));
        return (
          <Card key={c.id} title={<span className="flex flex-wrap items-center gap-2"><Badge tone="red">{c.entity === "daily_report" ? "日報" : "経費"}</Badge>{KIND[c.kind]}</span>}>
            <p className="mb-2 text-xs text-slate-500">検出：{dt(c.created_at)}　レコードID：{c.sheet_record_id}</p>
            {c.kind === "duplicate_id" ? (
              <Alert tone="orange">現場シートの {String((after as { row?: number }).row ?? "")} 行目が、他の行と同じレコードIDになっています。現場シートで、コピーした行の「レコードID」欄（非表示の列）を空にするよう現場に伝えるか、本部で直してください。直したら「対応済みにする」を押します。</Alert>
            ) : (
              <div className="overflow-x-auto"><table className="data"><thead><tr><th>項目</th><th>本部の今の内容</th><th>{c.kind === "deleted" ? "現場シート" : "現場シートの新しい内容"}</th></tr></thead><tbody>
                {c.kind === "deleted" ? <tr><td colSpan={3} className="font-bold text-red-700">現場シートからこの行が消えました。本部のデータは消していません。</td></tr> : null}
                {(c.kind === "deleted" ? keys : diff.length ? diff : keys).map((k) => <tr key={k} className={diff.includes(k) ? "bg-yellow-50" : ""}><td className="font-bold">{LABEL[k]}</td><td>{show(k, before[k])}</td><td className={diff.includes(k) ? "font-bold text-red-700" : ""}>{c.kind === "deleted" ? "（削除）" : show(k, after[k])}</td></tr>)}
              </tbody></table></div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {c.kind === "duplicate_id" ? <ConfirmAction action={resolveConflictAction} fields={{ id: c.id, decision: "reject" }} label="対応済みにする" title="対応済みにする" size="md" /> : <>
                <ConfirmAction action={resolveConflictAction} fields={{ id: c.id, decision: "accept" }} label={c.kind === "deleted" ? "本部のデータも削除する" : "現場の内容を採用する"} variant="primary" size="md" title="現場の内容を採用" body={c.kind === "deleted" ? "本部のデータを削除します（承認済み・請求済み・締め済みのものは削除できません）。" : "本部のデータを現場シートの内容に変更します。承認済みのものは「未確認」に戻るので、もう一度確認・承認してください。人件費などは再計算が必要です。"} needReason reasonLabel="判断の理由・メモ" />
                <ConfirmAction action={resolveConflictAction} fields={{ id: c.id, decision: "reject" }} label="本部の内容を残す" size="md" title="本部の内容を残す" body="本部のデータは変更しません（変更前と変更後は履歴に残ります）。必要なら現場に連絡して、シートを元に戻してもらってください。" needReason reasonLabel="判断の理由・メモ" />
              </>}
            </div>
          </Card>
        );
      })}
      {d.done.length > 0 && <Card title="最近の対応履歴"><ul className="text-sm">{d.done.map((c) => <li key={c.id}>{dt(c.resolved_at)}　{KIND[c.kind]}　→ {c.status === "accepted" ? "現場の内容を採用" : "本部の内容を残す"}{c.note ? `（${c.note}）` : ""}</li>)}</ul></Card>}
    </div>
  );
}
