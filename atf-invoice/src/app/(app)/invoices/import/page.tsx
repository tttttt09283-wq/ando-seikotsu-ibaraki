import { PageHeader, Card, Field, Input, Select, Alert } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client";
import { prisma } from "@/lib/db";
import { importPastAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function ImportPast() {
  const customers = await prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { code: "asc" } });
  return (
    <div className="space-y-4">
      <PageHeader title="既存の請求書PDFを登録" description="これまでに作った請求書（PDF）を保存し、金額・日付を入力して「過去の請求書」として管理します。入金管理の対象になります。" />
      <Alert>PDFの原本は変更しません。コピーを保存先フォルダ（請求書/年/月/取引先）に保存し、ハッシュ値を記録します。PDFから金額を自動で読み取る機能は未実装のため、金額などは画面を見ながら入力してください。</Alert>
      <Card>
        <ActionForm action={importPastAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="PDFファイル" required className="sm:col-span-2"><input type="file" name="file" accept="application/pdf" required className="block w-full rounded-lg border border-slate-300 bg-white p-2" /></Field>
          <Field label="取引先" required><Select name="customerId" required defaultValue=""><option value="">選んでください</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="請求書番号" required hint="元の請求書の番号。重複は登録できません"><Input name="invoiceNumber" required /></Field>
          <Field label="請求日" required><Input type="date" name="issueDate" required /></Field>
          <Field label="支払期限"><Input type="date" name="dueDate" /></Field>
          <Field label="件名"><Input name="subject" /></Field>
          <div />
          <Field label="税抜金額" required><Input name="subtotal" inputMode="numeric" required /></Field>
          <Field label="消費税額" required><Input name="taxTotal" inputMode="numeric" required /></Field>
          <Field label="税込合計（請求額）" required hint="税抜＋消費税と一致するか確認します"><Input name="total" inputMode="numeric" required /></Field>
          <div className="sm:col-span-2"><SubmitButton size="lg">登録する</SubmitButton></div>
        </ActionForm>
      </Card>
    </div>
  );
}
