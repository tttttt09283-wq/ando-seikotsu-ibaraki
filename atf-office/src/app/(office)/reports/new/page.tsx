import { withUser } from "@/lib/server/session";
import { PageHeader, Card, Alert } from "@/components/ui";
import { ReportForm } from "@/components/report-form";
import { options } from "@/lib/server/options";

export default async function NewReport() {
  const o = await withUser((tx) => options(tx));
  return <div className="space-y-4"><PageHeader title="本部で日報を登録" description="過去の日報や、現場シートに入力されなかった日報を本部で登録します。" /><Alert>本部で登録した日報は現場シートには書き込みません（本部のデータとして管理します）。</Alert><Card><ReportForm employees={o.employees} projects={o.projects} trades={o.trades} /></Card></div>;
}
