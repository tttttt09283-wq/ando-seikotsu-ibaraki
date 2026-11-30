import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, Field, Input, Select, TableWrap, Badge } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { MonthPicker } from "@/components/month-picker";
import { pickMonth } from "@/lib/server/month";
import { expectedSales, invoiceBalances } from "@/lib/server/services/finance";
import { yen, REVENUE_KIND } from "@/lib/format";
import { addRevenueAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Revenue({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const m = pickMonth((await searchParams).month);
  const d = await withUser(async (tx) => {
    const rows = await tx`select r.recognized_on::text, r.kind, r.status, r.description, r.amount, p.sheet_label, i.number from revenue_entries r join projects p on p.id = r.project_id left join invoices i on i.id = r.invoice_id where r.recognized_on between ${m.start} and ${m.end} order by r.recognized_on, p.sheet_label`;
    const [inv] = await tx`select coalesce(sum(total),0)::bigint as v from invoices where status = 'issued' and issue_date between ${m.start} and ${m.end}`;
    const [paid] = await tx`select coalesce(sum(amount),0)::bigint as v from payments where status = 'active' and paid_on between ${m.start} and ${m.end}`;
    const lumps = await tx`select id, sheet_label as name, contract_type, contract_amount, (select coalesce(sum(amount),0) from revenue_entries r where r.project_id = p.id and r.kind in ('lump_full','lump_progress','lump_installment'))::bigint as booked from projects p order by sheet_label`;
    return { rows, inv: Number(inv.v), paid: Number(paid.v), expected: await expectedSales(tx, m.start, m.end), lumps, bal: await invoiceBalances(tx) };
  });
  const confirmed = d.rows.filter((r) => r.status === "confirmed").reduce((s, r) => s + Number(r.amount), 0);
  return (
    <div className="space-y-4">
      <PageHeader title="売上" description="売上見込・確定売上・請求額・入金額を分けて管理します（売上は税抜、請求額・入金額は税込）。" />
      <MonthPicker ym={m.ym} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="売上見込（まだ請求していない分）" value={yen(d.expected)} sub="承認済み日報・未確定の請負計上" />
        <Stat label="確定売上（売上認識日基準）" value={yen(confirmed)} tone="green" />
        <Stat label="請求額（請求日基準・税込）" value={yen(d.inv)} />
        <Stat label="入金額（入金日基準）" value={yen(d.paid)} tone="green" />
      </div>
      <Card title="請負契約の売上を計上（一括・出来高・分割・追加・減額）">
        <ActionForm action={addRevenueAction} resetOnSuccess className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <Field label="現場" required><Select name="project_id" required defaultValue=""><option value="">選んでください</option>{d.lumps.map((p) => <option key={p.id} value={p.id}>{p.name}{p.contract_type === "lump" ? `（契約 ${yen(Number(p.contract_amount))}・計上済 ${yen(Number(p.booked))}）` : "（人工契約：追加・減額のみ）"}</option>)}</Select></Field>
          <Field label="種類"><Select name="kind" defaultValue="lump_installment"><option value="lump_installment">分割請求</option><option value="lump_progress">出来高請求</option><option value="lump_full">一括請求</option><option value="additional">追加工事</option><option value="reduction">減額調整</option></Select></Field>
          <Field label="売上認識日" required><Input type="date" name="recognized_on" defaultValue={m.end} /></Field>
          <Field label="金額（税抜）" required><Input name="amount" inputMode="numeric" required /></Field>
          <Field label="内容"><Input name="description" placeholder="例：第1回（30%）" /></Field>
          <div><SubmitButton>計上する</SubmitButton></div>
        </ActionForm>
        <p className="mt-2 text-xs text-slate-500">一括・出来高・分割の合計は契約金額を超えられません（同じ契約金額を毎月重複して計上しないため）。計上した売上は、請求書を確定すると「確定売上」になります。</p>
      </Card>
      <TableWrap><table className="data"><thead><tr><th>売上認識日</th><th>現場</th><th>種類</th><th>内容</th><th>状態</th><th>請求書</th><th className="num">金額（税抜）</th></tr></thead><tbody>
        {d.rows.map((r, i) => <tr key={i}><td>{r.recognized_on}</td><td>{r.sheet_label}</td><td>{REVENUE_KIND[r.kind]}</td><td>{r.description}</td><td>{r.status === "confirmed" ? <Badge tone="green">確定</Badge> : <Badge tone="orange">見込</Badge>}</td><td>{r.number ?? "未請求"}</td><td className="num">{yen(Number(r.amount))}</td></tr>)}
      </tbody></table></TableWrap>
    </div>
  );
}
