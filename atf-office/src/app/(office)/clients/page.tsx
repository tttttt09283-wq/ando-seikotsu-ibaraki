import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Badge } from "@/components/ui";
import { ClientForm } from "@/components/master-forms";
import { termsLabel } from "@/lib/calc/dates";

export const dynamic = "force-dynamic";

export default async function Clients() {
  const rows = await withUser((tx) => tx`select c.*, (select count(*) from projects p where p.client_id = c.id)::int as projects from clients c order by c.status, c.kana, c.name`);
  return (
    <div className="space-y-4">
      <PageHeader title="取引先" description="締め日・支払条件から請求書の支払期限を自動で計算します。" />
      <Card title="取引先を追加"><ClientForm /></Card>
      <TableWrap><table className="data"><thead><tr><th>取引先</th><th>支払条件</th><th className="num">現場数</th><th>状態</th></tr></thead><tbody>
        {rows.map((c) => <tr key={c.id}><td className="font-bold">{c.name} <span className="text-xs font-normal">{c.honorific}</span><details className="mt-1"><summary className="cursor-pointer text-xs text-navy-700">編集</summary><div className="mt-2"><ClientForm c={c} /></div></details></td><td>{termsLabel({ closingDay: c.closing_day, payMonths: c.pay_months, payDay: c.pay_day })}</td><td className="num">{c.projects}</td><td>{c.status === "active" ? <Badge tone="green">取引中</Badge> : <Badge>取引停止</Badge>}</td></tr>)}
      </tbody></table></TableWrap>
    </div>
  );
}
