import { PageHeader, Card } from "@/components/ui";
import { CustomerForm } from "@/components/settings-forms";
import { getSettings } from "@/lib/services/settings";

export default async function NewCustomer() {
  const s = await getSettings();
  return (
    <div>
      <PageHeader title="取引先を追加" description="締め日・支払条件を設定すると、請求書の支払期限が自動で計算されます。" />
      <Card><CustomerForm s={s} /></Card>
    </div>
  );
}
