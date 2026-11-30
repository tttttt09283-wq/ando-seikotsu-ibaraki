import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Stat, Field, Input, Select, TableWrap, Alert } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { cashPosition, cashForecast } from "@/lib/server/services/finance";
import { yen } from "@/lib/format";
import { todayJST } from "@/lib/calc/dates";
import { cashTxAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Cash() {
  const today = todayJST();
  const d = await withUser(async (tx) => ({
    balance: await cashPosition(tx, today),
    fc: await cashForecast(tx, today),
    co: (await tx`select opening_cash, opening_cash_date::text from company_settings where id = 1`)[0],
    txs: await tx`select txn_date::text, direction, kind, category, amount, notes from cash_transactions order by txn_date desc limit 50`,
  }));
  let run = d.balance;
  return (
    <div className="space-y-4">
      <PageHeader title="資金繰り" description="期首残高に、実際の入金・支払いを足し引きした推定残高です。売上と入金、費用と支払いは別に数えます。" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label="現預金残高（推定）" value={yen(d.balance)} /><Stat label="期首残高" value={yen(Number(d.co.opening_cash))} sub={`${d.co.opening_cash_date} 時点（設定で変更）`} /><Stat label="期限超過の未入金" value={yen(d.fc.overdue)} tone="red" sub="予定には含めていません" /></div>
      <Card title="今後3か月の入出金予定">
        <TableWrap><table className="data"><thead><tr><th>月</th><th className="num">入金予定</th><th className="num">支払予定</th><th className="num">差引</th><th className="num">月末残高（予定）</th></tr></thead><tbody>
          {d.fc.months.map((m) => { run += m.inflow - m.outflow; return <tr key={m.label}><td>{m.label}</td><td className="num">{yen(m.inflow)}</td><td className="num">{yen(m.outflow)}</td><td className="num">{yen(m.inflow - m.outflow)}</td><td className={`num font-bold ${run < 0 ? "text-red-700" : ""}`}>{yen(run)}</td></tr>; })}
        </tbody></table></TableWrap>
        <Alert className="mt-3">入金予定＝請求書の支払期限ごとの未入金残高＋登録した入金予定。支払予定＝未精算の立替金＋登録した支払予定（給与・家賃・外注費など、まだ登録していない支払いは含まれません）。</Alert>
      </Card>
      <Card title="入出金の実績・予定を登録（給与支払・借入・家賃など）">
        <ActionForm action={cashTxAction} resetOnSuccess className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7 lg:items-end">
          <Field label="日付"><Input type="date" name="txn_date" defaultValue={today} /></Field>
          <Field label="入金・支払"><Select name="direction" defaultValue="out"><option value="out">支払</option><option value="in">入金</option></Select></Field>
          <Field label="実績・予定"><Select name="kind" defaultValue="planned"><option value="planned">予定</option><option value="actual">実績</option></Select></Field>
          <Field label="内容"><Input name="category" placeholder="例：給与支払" /></Field>
          <Field label="金額"><Input name="amount" inputMode="numeric" required /></Field>
          <Field label="備考"><Input name="notes" /></Field>
          <SubmitButton>登録</SubmitButton>
        </ActionForm>
        <TableWrap><table className="data mt-3"><thead><tr><th>日付</th><th>区分</th><th>内容</th><th className="num">金額</th><th>備考</th></tr></thead><tbody>{d.txs.map((t, i) => <tr key={i}><td>{t.txn_date}</td><td>{t.kind === "actual" ? "実績" : "予定"}・{t.direction === "in" ? "入金" : "支払"}</td><td>{t.category}</td><td className="num">{yen(Number(t.amount))}</td><td>{t.notes}</td></tr>)}</tbody></table></TableWrap>
      </Card>
    </div>
  );
}
