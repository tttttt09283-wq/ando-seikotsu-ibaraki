import { Nav } from "@/components/nav";
import { requireUser } from "@/lib/server/session";
import { asUser } from "@/lib/server/db";

export const dynamic = "force-dynamic";
// PDF作成・同期は時間がかかることがあるため（サーバーレスの実行時間の上限）
export const maxDuration = 60;

export default async function OfficeLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [b] = await asUser(user.id, (tx) => tx`select
    (select count(*) from sync_conflicts where status = 'open')::int as conflicts,
    (select count(*) from daily_reports where status = 'pending')::int as reports,
    (select count(*) from expenses where approval_status = 'pending')::int as expenses`);
  return (
    <div className="min-h-screen">
      <Nav user={user} badges={{ "/conflicts": b.conflicts, "/reports": b.reports, "/expenses": b.expenses }} />
      <main className="pb-16 lg:pl-64"><div className="mx-auto max-w-[1400px] px-3 py-5 sm:px-6">{children}</div></main>
    </div>
  );
}
