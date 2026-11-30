import { PageHeader, Card, Empty, LinkButton } from "@/components/ui";
import { WorkLogForm } from "@/components/worklog-form";
import { workLogFormData } from "@/lib/services/worklog-form-data";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function NewWorkLog({ searchParams }: { searchParams: Promise<{ site?: string; date?: string }> }) {
  const sp = await searchParams;
  const d = await workLogFormData();
  if (!d.customers.length) return <div><PageHeader title="日報入力" /><Empty title="取引先が登録されていません"><LinkButton href="/customers/new">取引先を追加する</LinkButton></Empty></div>;
  const site = sp.site ? await prisma.site.findUnique({ where: { id: Number(sp.site) }, include: { customer: true } }) : null;
  const custId = site?.customerId ?? d.recentCustomerIds[0] ?? "";
  const cust = d.customers.find((c) => c.id === custId);
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : d.today;
  return (
    <div>
      <PageHeader title="日報入力" description="取引先・現場・人工数を選んで「登録する」を押すだけで完了です。" />
      <Card>
        <WorkLogForm
          mode="new"
          {...d}
          initial={{ workDate: date, customerId: custId, siteId: site?.id ?? "", description: "", manDays: "1", unitPrice: String(site?.unitPrice ?? cust?.defaultUnitPrice ?? d.defaultUnitPrice), workHours: "", transport: "", highway: "", parking: "", material: "", other: "", otherLabel: "", taxCategory: "T10", notes: "" }}
        />
      </Card>
    </div>
  );
}
