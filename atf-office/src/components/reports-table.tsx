"use client";
import Link from "next/link";
import { BulkForm, Check } from "./bulk";
import { Badge, TableWrap } from "./ui";
import { ConfirmAction } from "./client";
import { approveReportsAction, returnReportAction } from "@/app/actions";

type Row = { id: string; work_date: string; employee: string; project: string; trade: string; man_days: string; overtime_hours: string; description: string; status: string; source: string; billed: boolean; return_reason: string };
const ST: Record<string, [string, "orange" | "green" | "red"]> = { pending: ["未確認", "orange"], approved: ["承認済", "green"], returned: ["差し戻し", "red"] };
const n = (s: string) => Number(s).toString();

export function ReportsTable({ rows }: { rows: Row[] }) {
  const selectable = rows.filter((r) => r.status !== "approved").map((r) => r.id);
  return (
    <BulkForm action={approveReportsAction} ids={selectable} buttons={[{ label: "選んだ日報をまとめて承認", variant: "success" }]}>
      {(sel) => (
        <TableWrap>
          <table className="data">
            <thead><tr><th><Check checked={sel.all} onChange={sel.toggleAll} label="未承認をすべて選ぶ" /></th><th>作業日</th><th>氏名</th><th>現場</th><th>工種</th><th className="num">人工</th><th className="num">残業</th><th>作業内容</th><th>状態</th><th>操作</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.status === "pending" ? "bg-orange-50/40" : ""}>
                  <td>{r.status !== "approved" && <Check checked={sel.checked(r.id)} onChange={() => sel.toggle(r.id)} label={`${r.work_date} ${r.employee}`} />}</td>
                  <td className="whitespace-nowrap">{r.work_date}</td><td>{r.employee}</td><td>{r.project}</td><td>{r.trade}</td>
                  <td className="num">{n(r.man_days)}</td><td className="num">{Number(r.overtime_hours) ? n(r.overtime_hours) : ""}</td>
                  <td className="max-w-xs truncate">{r.description}</td>
                  <td><Badge tone={ST[r.status][1]}>{ST[r.status][0]}</Badge>{r.billed && <Badge tone="blue" className="ml-1">請求済</Badge>}{r.source === "office" && <Badge className="ml-1">本部</Badge>}{r.status === "returned" && <div className="text-xs text-red-700">{r.return_reason}</div>}</td>
                  <td className="whitespace-nowrap">
                    <Link href={`/reports/${r.id}`} className="mr-2 text-navy-700 underline">確認・修正</Link>
                    {r.status !== "returned" && !r.billed && <ConfirmAction action={returnReportAction} fields={{ id: r.id }} label="差し戻し" title="日報の差し戻し" body="差し戻すと承認前の状態になります。現場シートで直されると、次の同期で「未確認」に戻ります。" needReason reasonLabel="差し戻しの理由（現場への連絡用）" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </BulkForm>
  );
}
