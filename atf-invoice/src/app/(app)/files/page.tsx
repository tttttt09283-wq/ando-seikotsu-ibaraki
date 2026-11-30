import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PageHeader, TableWrap, Select, Button, Input, Badge, Empty, Alert } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { checkFile } from "@/lib/services/files";
import { rootDir } from "@/lib/services/settings";
import { looksLikeCloudSync } from "@/lib/paths";
import { todayJST, parts, nowJSTString } from "@/lib/dates";
import { openFolderAction } from "@/app/actions";

export const dynamic = "force-dynamic";
const KIND: Record<string, string> = { INVOICE_PDF: "請求書PDF", IMPORTED_PDF: "既存請求書PDF", BANK_CSV: "銀行CSV原本", REPORT: "帳票", SEAL: "角印", LOGO: "ロゴ" };

export default async function Files({ searchParams }: { searchParams: Promise<{ year?: string; month?: string; customer?: string; kind?: string; q?: string }> }) {
  const sp = await searchParams;
  const root = await rootDir();
  const where: Prisma.FileRecordWhereInput = { kind: { in: sp.kind ? [sp.kind] : ["INVOICE_PDF", "IMPORTED_PDF", "BANK_CSV", "REPORT"] } };
  if (sp.year && /^\d{4}$/.test(sp.year)) where.docDate = sp.month ? { startsWith: `${sp.year}-${String(sp.month).padStart(2, "0")}` } : { startsWith: sp.year };
  if (Number(sp.customer)) where.customerId = Number(sp.customer);
  if (sp.q) where.OR = [{ fileName: { contains: sp.q } }, { invoice: { invoiceNumber: { contains: sp.q } } }];
  const files = await prisma.fileRecord.findMany({ where, include: { invoice: { select: { invoiceNumber: true, billToName: true, id: true } } }, orderBy: [{ docDate: "desc" }, { id: "desc" }], take: 300 });
  const states = await Promise.all(files.map((f) => checkFile(f)));
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  const [ty] = parts(todayJST());
  const missing = states.filter((s) => s !== "OK").length;
  const invoiceIds = [...new Set(files.filter((f) => f.invoiceId).map((f) => f.invoiceId))].join(",");
  return (
    <div className="space-y-4">
      <PageHeader title="ファイル管理" description={<>保存先：<b className="break-all">{root}</b>{looksLikeCloudSync(root) && <Badge tone="blue" className="ml-2">クラウド同期フォルダ</Badge>}</>} actions={<ActionForm action={openFolderAction}><input type="hidden" name="path" value={root} /><SubmitButton variant="secondary">保存フォルダを開く</SubmitButton></ActionForm>} />
      <form className="flex flex-wrap gap-2">
        <Select name="year" defaultValue={sp.year ?? ""} className="w-32"><option value="">全年度</option>{Array.from({ length: 6 }, (_, i) => ty - i).map((y) => <option key={y} value={y}>{y}年</option>)}</Select>
        <Select name="month" defaultValue={sp.month ?? ""} className="w-28"><option value="">全月</option>{Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}月</option>)}</Select>
        <Select name="customer" defaultValue={sp.customer ?? ""} className="w-44"><option value="">全取引先</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select name="kind" defaultValue={sp.kind ?? ""} className="w-40"><option value="">すべての種類</option>{Object.entries(KIND).slice(0, 4).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Input name="q" defaultValue={sp.q ?? ""} placeholder="ファイル名・請求書番号" className="w-56" />
        <Button type="submit" variant="secondary">検索</Button>
        {invoiceIds && <a href={`/api/invoices/zip?ids=${invoiceIds}`} className="inline-flex h-11 items-center rounded-lg border border-navy-200 bg-white px-4 font-bold text-navy-700 hover:bg-navy-50">表示中の請求書PDFをZIPで出力</a>}
      </form>
      {missing > 0 && <Alert tone="red">{missing}件のファイルが見つからないか、内容が変わっています。保存先から移動・削除・上書きされていないか確認してください。</Alert>}
      {!files.length ? <Empty title="ファイルがありません" /> : (
        <TableWrap>
          <table className="data">
            <thead><tr><th>日付</th><th>種類</th><th>ファイル名</th><th>請求書</th><th>状態</th><th>保存日時</th><th>操作</th></tr></thead>
            <tbody>
              {files.map((f, i) => (
                <tr key={f.id}>
                  <td>{f.docDate}</td>
                  <td>{KIND[f.kind] ?? f.kind}{f.version && f.version > 1 ? ` v${f.version}` : ""}</td>
                  <td className="max-w-md break-all"><div className="font-bold">{f.fileName}</div><div className="text-xs text-slate-500">{f.absPath}</div></td>
                  <td>{f.invoice && <a href={`/invoices/${f.invoice.id}`} className="text-navy-700 underline">{f.invoice.invoiceNumber}</a>}</td>
                  <td>{states[i] === "OK" ? <Badge tone="green">OK</Badge> : states[i] === "MISSING" ? <Badge tone="red">見つかりません</Badge> : <Badge tone="red">内容が変更されています</Badge>}</td>
                  <td className="whitespace-nowrap text-xs">{nowJSTString(f.createdAt)}</td>
                  <td className="whitespace-nowrap">{states[i] !== "MISSING" && <><a href={`/api/files/${f.id}`} target="_blank" className="mr-2 text-navy-700 underline">表示</a><a href={`/api/files/${f.id}?download=1`} className="text-navy-700 underline">ダウンロード</a></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}
