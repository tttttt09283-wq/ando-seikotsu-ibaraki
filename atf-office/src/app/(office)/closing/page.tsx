import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Badge, Alert } from "@/components/ui";
import { ConfirmAction } from "@/components/client";
import { pickMonth } from "@/lib/server/month";
import { dt } from "@/lib/format";
import { closeMonthAction, reopenMonthAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Closing() {
  const m = pickMonth();
  const d = await withUser(async (tx, u) => ({ rows: await tx`select month::text, status, closed_at, reopened_at, reopen_reason from monthly_closings order by month desc`, admin: u.role === "admin" }));
  const months: string[] = [];
  for (let k = 0; k < 6; k++) { const dd = new Date(`${m.start}T00:00:00Z`); dd.setUTCMonth(dd.getUTCMonth() - k); const s = dd.toISOString().slice(0, 7) + "-01"; if (s >= "2026-11-01") months.push(s); }
  return (
    <div className="space-y-4">
      <PageHeader title="月締め" description="締めた月の日報・経費・売上・入金・人件費は変更できなくなります（データベースでも止めています）。" />
      <Alert>締めるには、その月の日報・経費をすべて承認（または差し戻し・却下）し、「確認が必要な変更」を片付けておく必要があります。締めの解除は管理者だけができ、理由を記録します。</Alert>
      <Card>
        <TableWrap><table className="data"><thead><tr><th>月</th><th>状態</th><th>締めた日時</th><th>解除の記録</th><th>操作</th></tr></thead><tbody>
          {months.map((mo) => { const r = d.rows.find((x) => x.month === mo); const closed = r?.status === "closed"; return (
            <tr key={mo}><td className="font-bold">{mo.slice(0, 7)}</td><td>{closed ? <Badge tone="navy">締め済み</Badge> : <Badge tone="orange">未締め</Badge>}</td><td>{dt(r?.closed_at)}</td><td className="text-sm">{r?.reopened_at ? `${dt(r.reopened_at)}　${r.reopen_reason}` : ""}</td>
              <td>{closed ? (d.admin ? <ConfirmAction action={reopenMonthAction} fields={{ month: mo }} label="締めを解除" title="締めの解除" body="解除すると、この月のデータを変更できるようになります。修正が終わったら、もう一度締めてください。" needReason danger /> : "解除は管理者のみ") : <ConfirmAction action={closeMonthAction} fields={{ month: mo }} label="この月を締める" variant="primary" title="月締め" body={`${mo.slice(0, 7)} を締めます。以後、この月のデータは変更できません。`} />}</td></tr>); })}
        </tbody></table></TableWrap>
      </Card>
    </div>
  );
}
