import Link from "next/link";
import { prisma } from "@/lib/db";
import { getSettings, rootDir, backupDir } from "@/lib/services/settings";
import { defaultRootDir, dbFilePath, isDemo } from "@/lib/env";
import { PageHeader, Card, Alert, LinkButton, Select, Button } from "@/components/ui";
import { CompanyForm, ImageUploadForm, UnitPriceForm, TaxForm, NumberingForm, InvoiceTextForm, FolderForm } from "@/components/settings-forms";
import { BankList, ItemMasterList, TemplateList, TargetForm } from "@/components/settings-extra";
import { todayJST, parts } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ty?: string }> }) {
  const s = await getSettings();
  const banks = await prisma.bankAccount.findMany({ orderBy: [{ active: "desc" }, { sortOrder: "asc" }] });
  const items = await prisma.itemMaster.findMany({ orderBy: { sortOrder: "asc" } });
  const templates = await prisma.textTemplate.findMany({ orderBy: [{ kind: "asc" }, { id: "asc" }] });
  const [cy] = parts(todayJST());
  const ty = Number((await searchParams).ty) || cy;
  const targets = Object.fromEntries((await prisma.salesTarget.findMany({ where: { year: ty } })).map((t) => [t.month, t.amount]));
  const sections = [["company", "会社情報"], ["banks", "振込先"], ["seal", "角印・ロゴ"], ["invoice", "請求書の設定"], ["folders", "保存先"], ["items", "品目マスタ"], ["templates", "文例"], ["targets", "売上目標"], ["system", "システム情報"]];
  return (
    <div className="space-y-4">
      <PageHeader title="設定" actions={<><LinkButton href="/settings/backup" variant="secondary">バックアップ・復元</LinkButton><LinkButton href="/setup?step=1" variant="ghost">初期設定ウィザード</LinkButton></>} />
      <nav className="flex flex-wrap gap-1">{sections.map(([id, l]) => <a key={id} href={`#${id}`} className="rounded-full bg-white px-3 py-1 text-sm font-bold text-navy-700 shadow-sm hover:bg-navy-50">{l}</a>)}</nav>
      <div id="company"><Card title="会社情報"><CompanyForm s={s} /><p className="mt-2 text-xs text-slate-500">変更しても、発行済みの請求書（PDF・内容）は発行時点の会社情報のままです。</p></Card></div>
      <div id="banks"><Card title="振込先（複数登録できます）"><BankList banks={banks} /></Card></div>
      <div id="seal" className="grid gap-4 lg:grid-cols-2">
        <Card title="会社角印"><ImageUploadForm kind="SEAL" current={s.sealFileId ? `/api/files/${s.sealFileId}` : null} /></Card>
        <Card title="会社ロゴ（任意）"><ImageUploadForm kind="LOGO" current={s.logoFileId ? `/api/files/${s.logoFileId}` : null} /></Card>
      </div>
      <div id="invoice" className="space-y-4">
        <Card title="標準人工単価・支払条件・日報の集計方法"><UnitPriceForm s={s} /></Card>
        <Card title="消費税・端数処理・年度"><TaxForm s={s} /></Card>
        <Card title="請求書番号"><NumberingForm s={s} /></Card>
        <Card title="請求書の文面・通知"><InvoiceTextForm s={s} /></Card>
      </div>
      <div id="folders" className="grid gap-4 lg:grid-cols-2">
        <Card title="PDF・書類の保存先"><FolderForm s={s} kind="pdf" defaultRoot={defaultRootDir()} /><p className="mt-2 break-all text-sm">現在：<b>{await rootDir()}</b></p></Card>
        <Card title="バックアップの保存先"><FolderForm s={s} kind="backup" defaultRoot={defaultRootDir()} /><p className="mt-2 break-all text-sm">現在：<b>{await backupDir()}</b></p></Card>
      </div>
      <div id="items"><Card title="品目マスタ（請求書の明細で選べる品目）"><ItemMasterList items={items} /></Card></div>
      <div id="templates"><Card title="文例（備考・送付文・入金確認依頼）"><TemplateList templates={templates} /></Card></div>
      <div id="targets">
        <Card title="売上目標" actions={<form className="flex gap-2"><Select name="ty" defaultValue={ty} className="h-9 w-28 text-sm">{[cy - 1, cy, cy + 1].map((y) => <option key={y} value={y}>{y}年</option>)}</Select><Button size="sm" variant="secondary" type="submit">切替</Button></form>}>
          <TargetForm key={ty} year={ty} values={targets} />
        </Card>
      </div>
      <div id="system">
        <Card title="システム情報">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-bold text-slate-500">データベースの場所</dt><dd className="break-all">{dbFilePath()}</dd></div>
            <div><dt className="text-xs font-bold text-slate-500">動作モード</dt><dd>{isDemo() ? "デモ版（デモ用データベース）" : "通常（実データ）"}</dd></div>
            <div><dt className="text-xs font-bold text-slate-500">アクセス</dt><dd>このパソコン（localhost）からのみ利用できます</dd></div>
            <div><dt className="text-xs font-bold text-slate-500">外部への送信</dt><dd>請求書・銀行明細・個人情報を外部へ送信する機能はありません</dd></div>
          </dl>
          <Alert className="mt-3">操作の練習には「ATF請求書管理_デモ起動.command」を使ってください。デモ用のデータは別のデータベースに入り、実データとは混ざりません。<Link href="/settings/backup" className="ml-1 underline">バックアップはこちら</Link></Alert>
        </Card>
      </div>
    </div>
  );
}
