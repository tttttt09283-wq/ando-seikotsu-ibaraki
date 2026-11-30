import { withUser } from "@/lib/server/session";
import { PageHeader, Card } from "@/components/ui";
import { ProjectForm } from "@/components/master-forms";
import { options } from "@/lib/server/options";
export default async function NewProject() {
  const o = await withUser((tx) => options(tx));
  return <div className="space-y-4"><PageHeader title="現場を登録" description="登録後、「スプレッドシート連携」で現場シートに反映すると、プルダウンに現場名が出ます。" /><Card><ProjectForm clients={o.clients} trades={o.trades} /></Card></div>;
}
