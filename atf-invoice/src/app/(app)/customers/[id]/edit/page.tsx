import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PageHeader, Card } from "@/components/ui";
import { CustomerForm } from "@/components/settings-forms";
import { getSettings } from "@/lib/services/settings";

export default async function EditCustomer({ params }: { params: Promise<{ id: string }> }) {
  const c = await prisma.customer.findUnique({ where: { id: Number((await params).id) }, include: { aliases: true } });
  if (!c) notFound();
  return (
    <div>
      <PageHeader title={`取引先の編集：${c.name}`} description="変更しても、発行済みの請求書の内容は変わりません。" />
      <Card><CustomerForm c={c} s={await getSettings()} /></Card>
    </div>
  );
}
