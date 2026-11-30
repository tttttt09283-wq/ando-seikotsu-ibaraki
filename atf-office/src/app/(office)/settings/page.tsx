import { withUser } from "@/lib/server/session";
import { PageHeader, Card, TableWrap, Badge, Alert } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { CompanyForm, UserForm, SimpleMasterForm } from "@/components/settings-forms";
import { COST_TYPE } from "@/lib/format";
import { toggleMasterAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const d = await withUser(async (tx, u) => ({
    admin: u.role === "admin",
    me: u.id,
    co: (await tx`select *, management_start::text, opening_cash_date::text from company_settings where id = 1`)[0],
    users: u.role === "admin" ? await tx`select p.*, a.email from profiles p join app.user_emails() a on a.id = p.id order by p.created_at` : [],
    trades: await tx`select * from trades order by sort, name`,
    cats: await tx`select * from expense_categories order by kind, sort, name`,
  }));
  return (
    <div className="space-y-4">
      <PageHeader title="設定" />
      {!d.admin && <Alert>会社情報・利用者の設定は管理者だけが変更できます。</Alert>}
      {d.admin && <Card title="会社情報（請求書に表示）"><CompanyForm c={d.co} /></Card>}
      {d.admin && (
        <Card title="利用者と権限">
          <p className="mb-3 text-sm text-slate-600">管理者：すべての操作。経理担当：日報・経費・請求・入金などの業務（会社設定・利用者・連携設定・締め解除はできません）。給与情報は「給与情報を見られる」にチェックした人だけが見られます。現場スタッフには本部システムの利用者を作りません。</p>
          <div className="space-y-3">{d.users.map((u) => <div key={u.id} className="rounded-lg border border-slate-200 p-2"><div className="text-sm font-bold">{u.email} {u.id === d.me && <Badge>自分</Badge>}</div><UserForm u={u} /></div>)}</div>
          <h3 className="mb-2 mt-4 font-bold">利用者を追加</h3><UserForm />
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="工種"><SimpleMasterForm kind="trade" /><ul className="mt-3 space-y-1">{d.trades.map((t) => <li key={t.id} className="flex items-center justify-between">{t.name}{!t.active && <Badge>非表示</Badge>}<ActionForm action={toggleMasterAction}><input type="hidden" name="kind" value="trade" /><input type="hidden" name="id" value={t.id} /><SubmitButton size="sm" variant="ghost">{t.active ? "使わない" : "使う"}</SubmitButton></ActionForm></li>)}</ul></Card>
        <Card title="経費科目"><SimpleMasterForm kind="category" /><TableWrap><table className="data mt-3"><thead><tr><th>科目</th><th>区分</th><th /></tr></thead><tbody>{d.cats.map((c) => <tr key={c.id}><td>{c.name}{!c.active && <Badge className="ml-1">非表示</Badge>}</td><td>{c.kind === "project_cost" ? `現場原価（${COST_TYPE[c.cost_type] ?? "その他"}）` : "販管費"}</td><td><ActionForm action={toggleMasterAction}><input type="hidden" name="kind" value="category" /><input type="hidden" name="id" value={c.id} /><SubmitButton size="sm" variant="ghost">{c.active ? "使わない" : "使う"}</SubmitButton></ActionForm></td></tr>)}</tbody></table></TableWrap></Card>
      </div>
      <p className="text-sm text-slate-500">工種・経費科目を追加・変更したら、「スプレッドシート連携」で「現場シートに反映」を押すと現場のプルダウンに出ます。</p>
    </div>
  );
}
