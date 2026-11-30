import { PageHeader, Card, Select, Button, Input, Empty, Alert } from "@/components/ui";
import { BulkCreateForm, BulkIssueForm } from "@/components/bulk-forms";
import { bulkPreview } from "@/lib/services/worklogs";
import { prisma } from "@/lib/db";
import { todayJST, parts, monthEnd } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Bulk({ searchParams }: { searchParams: Promise<{ ym?: string; mode?: string; issueDate?: string }> }) {
  const sp = await searchParams;
  const [ty, tm] = parts(todayJST());
  const ym = sp.ym && /^\d{4}-\d{2}$/.test(sp.ym) ? sp.ym : `${ty}-${String(tm).padStart(2, "0")}`;
  const [y, m] = ym.split("-").map(Number);
  const mode = sp.mode === "MONTH" ? "MONTH" : "CLOSING";
  const issueDate = sp.issueDate && /^\d{4}-\d{2}-\d{2}$/.test(sp.issueDate) ? sp.issueDate : monthEnd(y, m);
  const rows = await bulkPreview(y, m, mode);
  const drafts = await prisma.invoice.findMany({ where: { status: "DRAFT", deletedAt: null }, include: { customer: true, _count: { select: { items: true } } }, orderBy: { id: "asc" } });
  return (
    <div className="space-y-4">
      <PageHeader title="月末一括請求書作成" description="①対象を選ぶ → ②取引先ごとの金額と日報を確認 → ③下書きを作成 → ④内容確認 → ⑤正式発行（PDF自動保存）" />
      <Card title="① 対象の選択">
        <form className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <label className="block"><span className="mb-1 block text-sm font-bold">対象年月</span><Input type="month" name="ym" defaultValue={ym} /></label>
          <label className="block"><span className="mb-1 block text-sm font-bold">期間の決め方</span><Select name="mode" defaultValue={mode}><option value="CLOSING">取引先ごとの締め日で区切る</option><option value="MONTH">月初〜月末で区切る</option></Select></label>
          <label className="block"><span className="mb-1 block text-sm font-bold">請求日</span><Input type="date" name="issueDate" defaultValue={issueDate} /></label>
          <Button type="submit" variant="secondary">未請求の日報を集計</Button>
        </form>
      </Card>
      <Card title="② 取引先ごとの請求予定（未請求の日報から）">
        {rows.length ? <BulkCreateForm rows={rows} year={y} month={m} mode={mode} issueDate={issueDate} /> : <Empty title="この期間に未請求の日報はありません" />}
        <Alert className="mt-3">請求済みの日報は自動で除外されます。他の下書きに含まれている日報は二重請求を防ぐため除外し、警告を表示します。集計方法（現場ごとにまとめる等）は「設定」で変更できます。</Alert>
      </Card>
      <Card title={`③ 下書きの確認と正式発行（下書き ${drafts.length}件）`}>
        {drafts.length ? <BulkIssueForm drafts={drafts.map((d) => ({ id: d.id, customer: d.customer.name, total: d.total, issueDate: d.issueDate, dueDate: d.dueDate, items: d._count.items }))} /> : <Empty title="下書きはありません" />}
      </Card>
    </div>
  );
}
