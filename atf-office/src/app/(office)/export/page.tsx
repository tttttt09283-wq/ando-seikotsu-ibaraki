import { PageHeader, Card, Field, Input, Select, Button } from "@/components/ui";
import { Importer } from "@/components/importer";
import { requireUser } from "@/lib/server/session";

export default async function ExportPage() {
  const u = await requireUser();
  return (
    <div className="space-y-4">
      <PageHeader title="データ出力・取込" description="CSV は Excel でそのまま開けます（文字化け対策済み）。" />
      <Card title="CSV出力">
        <form action="/api/export" method="get" className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <Field label="種類"><Select name="type" defaultValue="reports"><option value="staff">スタッフ</option><option value="clients">取引先</option><option value="projects">現場</option><option value="reports">日報</option><option value="mandays">人工（月・スタッフ別）</option><option value="expenses">経費</option><option value="revenue">売上</option><option value="invoices">請求書一覧</option><option value="payments">入金実績</option>{u.canViewSalary && <option value="payroll">人件費</option>}<option value="pl">月次PL</option></Select></Field>
          <Field label="期間（から）"><Input type="date" name="from" defaultValue="2026-11-01" /></Field>
          <Field label="期間（まで）"><Input type="date" name="to" /></Field>
          <Button type="submit" size="lg">CSVを出力</Button>
        </form>
      </Card>
      <Card title="既存データの取込（Excel・スプレッドシートから移行）"><Importer /></Card>
    </div>
  );
}
