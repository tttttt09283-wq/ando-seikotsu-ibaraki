import Link from "next/link";
import { getSettings } from "@/lib/services/settings";
import { prisma } from "@/lib/db";
import { defaultRootDir, isDemo } from "@/lib/env";
import { Card, Alert, Button } from "@/components/ui";
import { CompanyForm, BankAccountForm, ImageUploadForm, UnitPriceForm, TaxForm, NumberingForm, FolderForm, CustomerForm } from "@/components/settings-forms";
import { completeSetupAction, setupGotoAction } from "@/app/actions";

export const dynamic = "force-dynamic";

const STEPS = ["会社情報", "振込先", "会社角印", "標準人工単価", "税率・端数処理", "請求書番号", "PDF保存先", "バックアップ先", "取引先登録", "利用開始"];

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const s = await getSettings();
  const step = Math.min(Math.max(Number((await searchParams).step ?? s.setupStep) || 1, 1), 10);
  const banks = await prisma.bankAccount.findMany({ where: { active: true } });
  const customers = await prisma.customer.count();
  const seal = s.sealFileId ? `/api/files/${s.sealFileId}` : null;
  const skip = step < 10 && step !== 1 && (
    <form action={setupGotoAction}>
      <input type="hidden" name="step" value={step + 1} />
      <Button variant="ghost" type="submit">あとで設定する（スキップ）</Button>
    </form>
  );
  return (
    <div className="min-h-screen bg-slate-100 px-3 py-6">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-bold text-navy-700">ATF Invoice Manager 初期設定</h1>
        <p className="mt-1 text-sm text-slate-600">必須でない項目はスキップできます。すべて後から「設定」で変更できます。</p>
        {isDemo() && <Alert tone="orange" className="mt-3">デモ版です。ここで入力した内容はデモ用のデータベースにだけ保存され、実データとは混ざりません。</Alert>}
        <ol className="my-5 flex flex-wrap gap-1.5">
          {STEPS.map((t, i) => (
            <li key={t}>
              <form action={setupGotoAction}>
                <input type="hidden" name="step" value={i + 1} />
                <button className={`rounded-full px-3 py-1 text-xs font-bold ${i + 1 === step ? "bg-navy-700 text-white" : i + 1 < step ? "bg-navy-100 text-navy-700" : "bg-white text-slate-500"}`}>
                  {i + 1}. {t}
                </button>
              </form>
            </li>
          ))}
        </ol>
        <Card title={`STEP ${step}：${STEPS[step - 1]}`} actions={skip}>
          {step === 1 && <CompanyForm s={s} step={1} />}
          {step === 2 && (
            <div className="space-y-4">
              {banks.length > 0 && <Alert tone="green">登録済み：{banks.map((b) => `${b.bankName} ${b.branchName} ${b.accountType} ${b.accountNumber}`).join("、")}（さらに追加もできます）</Alert>}
              <p className="text-sm text-slate-600">請求書に表示する振込先です。複数登録できます。口座情報はこのパソコンのデータベースだけに保存されます。</p>
              <BankAccountForm step={2} />
            </div>
          )}
          {step === 3 && <ImageUploadForm kind="SEAL" step={3} current={seal} />}
          {step === 4 && <UnitPriceForm s={s} step={4} />}
          {step === 5 && <TaxForm s={s} step={5} />}
          {step === 6 && <NumberingForm s={s} step={6} />}
          {step === 7 && <FolderForm s={s} kind="pdf" step={7} defaultRoot={defaultRootDir()} />}
          {step === 8 && <FolderForm s={s} kind="backup" step={8} defaultRoot={defaultRootDir()} />}
          {step === 9 && (
            <div className="space-y-4">
              {customers > 0 && <Alert tone="green">取引先が{customers}件登録されています。続けて追加するか、次へ進んでください。</Alert>}
              <CustomerForm s={s} step={9} />
            </div>
          )}
          {step === 10 && (
            <div className="space-y-4">
              <p>設定が完了しました。「利用を開始する」を押すとホーム画面に進みます。</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                <li>会社名：{s.companyName || "未登録"}</li>
                <li>振込先：{banks.length}件</li>
                <li>角印：{s.sealFileId ? "登録済み" : "未登録"}</li>
                <li>登録番号：{s.invoiceRegNo || "未登録（登録番号のない請求書になります）"}</li>
                <li>保存先：{s.pdfRootDir || defaultRootDir()}</li>
                <li>取引先：{customers}件</li>
              </ul>
              <Alert>操作を試したい場合は、実データと分けるため「ATF請求書管理_デモ起動.command」を使ってください（デモ用の別データベースで動きます）。</Alert>
              <form action={completeSetupAction}>
                <Button size="lg" type="submit">利用を開始する</Button>
              </form>
            </div>
          )}
        </Card>
        {s.setupCompleted && <p className="mt-4 text-center"><Link href="/" className="text-navy-700 underline">ホームへ戻る</Link></p>}
      </div>
    </div>
  );
}
