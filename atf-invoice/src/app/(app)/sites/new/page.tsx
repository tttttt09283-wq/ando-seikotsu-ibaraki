import { prisma } from "@/lib/db";
import { PageHeader, Card } from "@/components/ui";
import { SiteForm } from "@/components/site-form";

export default async function NewSite({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const customers = await prisma.customer.findMany({ where: { deletedAt: null, status: "ACTIVE" }, orderBy: { code: "asc" }, select: { id: true, name: true } });
  return <div><PageHeader title="現場を追加" /><Card><SiteForm customers={customers} defaultCustomer={Number((await searchParams).customer) || undefined} /></Card></div>;
}
