import { PageHeader, Card } from "@/components/ui";
import { EmployeeForm } from "@/components/master-forms";
export default function NewStaff() {
  return <div className="space-y-4"><PageHeader title="スタッフを登録" description="登録後、「スプレッドシート連携」で現場シートに反映すると、プルダウンに名前が出ます。" /><Card><EmployeeForm /></Card></div>;
}
