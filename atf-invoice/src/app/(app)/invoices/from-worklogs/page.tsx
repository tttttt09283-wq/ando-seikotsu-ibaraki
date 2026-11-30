import { PageHeader, Card, Select, Button, Empty, TableWrap, Input, Badge } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { prisma } from "@/lib/db";
import { unbilledWorkLogs } from "@/lib/services/worklogs";
import { getSettings } from "@/lib/services/settings";
import { workLogTotal, AGGREGATION_LABELS } from "@/lib/worklog-calc";
import { yen, formatQuantity } from "@/lib/money";
import { todayJST } from "@/lib/dates";
import { draftFromWorkLogsAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function FromWorkLogs({ searchParams }: { searchParams: Promise<{ customer?: string; ids?: string }> }) {
  const sp = await searchParams;
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const cid = Number(sp.customer) || 0;
  const pre = new Set((sp.ids ?? "").split(",").map(Number).filter(Boolean));
  const logs = cid ? await unbilledWorkLogs({ customerId: cid }) : [];
  const s = await getSettings();
  return (
    <div className="space-y-4">
      <PageHeader title="日報から請求書を作成" />
      <Card>
        <form className="flex flex-wrap gap-2">
          <Select name="customer" defaultValue={cid || ""} className="w-60"><option value="">取引先を選ぶ</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <Button type="submit" variant="secondary">未請求の日報を表示</Button>
        </form>
      </Card>
      {cid > 0 && (
        logs.length === 0 ? <Empty title="未請求の日報はありません" /> : (
          <Card title="請求書に入れる日報を選んでください">
            <ActionForm action={draftFromWorkLogsAction}>
              <input type="hidden" name="customerId" value={cid} />
              <TableWrap>
                <table className="data">
                  <thead><tr><th>選択</th><th>作業日</th><th>現場</th><th>作業内容</th><th className="num">人工</th><th className="num">合計（税抜）</th><th>状態</th></tr></thead>
                  <tbody>{logs.map((l) => (
                    <tr key={l.id}>
                      <td><input type="checkbox" name="workLogId" value={l.id} defaultChecked={pre.size ? pre.has(l.id) : l.billingStatus === "UNBILLED"} className="h-5 w-5" aria-label={`${l.workDate}を選ぶ`} /></td>
                      <td>{l.workDate}</td><td>{l.site?.name}</td><td>{l.description}</td><td className="num">{formatQuantity(l.manDaysX1000)}</td><td className="num">{yen(workLogTotal(l))}</td>
                      <td>{l.billingStatus === "IN_DRAFT" ? <Badge tone="orange">他の下書きに含まれています</Badge> : <Badge tone="gray">未請求</Badge>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </TableWrap>
              <div className="mt-3 grid gap-3 sm:grid-cols-3 sm:items-end">
                <label className="block"><span className="mb-1 block text-sm font-bold">請求日</span><Input type="date" name="issueDate" defaultValue={todayJST()} /></label>
                <label className="block"><span className="mb-1 block text-sm font-bold">明細のまとめ方</span><Select name="mode" defaultValue={s.aggregationMode}>{Object.entries(AGGREGATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
                <SubmitButton size="lg">下書きを作成して編集へ</SubmitButton>
              </div>
            </ActionForm>
          </Card>
        )
      )}
    </div>
  );
}
