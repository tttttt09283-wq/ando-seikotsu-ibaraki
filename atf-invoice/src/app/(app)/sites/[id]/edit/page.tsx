import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card } from "@/components/ui";
import { SiteForm } from "@/components/site-form";

export default async function EditSite({ params }: { params: Promise<{ id: string }> }) {
  const site = await prisma.site.findUnique({ where: { id: Number((await params).id) } });
  if (!site) notFound();
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" }, select: { id: true, name: true } });
  return <div><PageHeader title={`現場の編集：${site.name}`} /><Card><SiteForm site={site} customers={customers} /></Card></div>;
}
