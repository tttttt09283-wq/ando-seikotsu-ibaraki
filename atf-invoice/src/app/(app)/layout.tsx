import { redirect } from "next/navigation";
import { Sidebar } from "@/components/nav";
import { getSettings } from "@/lib/services/settings";
import { isDemo, dbFilePath } from "@/lib/env";
import { looksLikeCloudSync } from "@/lib/paths";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  if (!s.setupCompleted) redirect("/setup");
  const cloud = looksLikeCloudSync(dbFilePath());
  return (
    <div className="min-h-screen">
      <Sidebar company={s.companyName || s.tradeName} demo={isDemo()} />
      <main className="pb-24 lg:pb-8 lg:pl-60">
        <div className="mx-auto max-w-[1400px] px-3 py-4 sm:px-6">
          {cloud && (
            <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
              データベースがクラウド同期フォルダの中にあります（{dbFilePath()}）。同期による破損を防ぐため、同期されないフォルダへ移してください。PDFやバックアップの保存先は同期フォルダでも問題ありません。
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
