import { prisma } from "@/lib/db";
import { PageHeader, Card, Field, Input, Select, Button, Alert } from "@/components/ui";
import { REPORT_TYPES } from "@/lib/services/reports";
import { todayJST, parts, monthStart, monthEnd } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Reports() {
  const [y, m] = parts(todayJST());
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const sites = await prisma.site.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" } });
  return (
    <div className="space-y-4">
      <PageHeader title="帳票・データ出力" description="期間・取引先・現場を指定して、CSV（Excelで開けます）またはPDFで出力します。" />
      <Card>
        <form action="/api/reports" method="get" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="帳票の種類"><Select name="type" defaultValue="invoices">{Object.entries(REPORT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="期間（開始）"><Input type="date" name="start" defaultValue={monthStart(y, m)} required /></Field>
          <Field label="期間（終了）"><Input type="date" name="end" defaultValue={monthEnd(y, m)} required /></Field>
          <Field label="取引先"><Select name="customer" defaultValue=""><option value="">すべて</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="現場（日報・現場別のみ）"><Select name="site" defaultValue=""><option value="">すべて</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="形式"><Select name="format" defaultValue="csv"><option value="csv">CSV（Excel用・文字化け対策済み）</option><option value="pdf">PDF（A4横）</option></Select></Field>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" name="save" value="1" className="h-5 w-5" />保存先フォルダにも保存する（売上集計／入金管理表フォルダ）</label>
          <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" size="lg">出力する</Button></div>
        </form>
      </Card>
      <Alert>年間の帳票は期間を1月1日〜12月31日（または年度）に指定してください。「年間売上集計表」は開始日の月から12か月分を出力します。CSVは「=」などで始まる値を無害化しています（CSVインジェクション対策）。Excel形式（.xlsx）の直接出力は未対応です（CSVをExcelで開いて保存してください）。</Alert>
    </div>
  );
}
