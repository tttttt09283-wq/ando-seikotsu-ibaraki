"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Home, PencilLine, List, HardHat, FilePlus2, Files, Wallet, Building2, BarChart3, FolderOpen, Settings, Menu, X, CalendarDays, Landmark, FileSpreadsheet } from "lucide-react";
import { cn } from "@/lib/cn";

export const NAV = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/worklogs/new", label: "日報入力", icon: PencilLine },
  { href: "/worklogs", label: "日報一覧", icon: List },
  { href: "/sites", label: "現場管理", icon: HardHat },
  { href: "/invoices/new", label: "請求書作成", icon: FilePlus2 },
  { href: "/invoices", label: "請求書一覧", icon: Files },
  { href: "/payments", label: "入金管理", icon: Wallet },
  { href: "/customers", label: "取引先管理", icon: Building2 },
  { href: "/analytics", label: "売上分析", icon: BarChart3 },
  { href: "/files", label: "ファイル管理", icon: FolderOpen },
  { href: "/settings", label: "設定", icon: Settings },
];
const EXTRA = [
  { href: "/bank", label: "銀行明細の照合", icon: Landmark },
  { href: "/calendar", label: "カレンダー", icon: CalendarDays },
  { href: "/reports", label: "帳票出力", icon: FileSpreadsheet },
];
const MOBILE = [NAV[0], NAV[1], NAV[5], NAV[6]];

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/worklogs") return path === "/worklogs" || /^\/worklogs\/\d/.test(path);
  if (href === "/invoices") return path === "/invoices" || /^\/invoices\/(\d|bulk|import|from)/.test(path);
  return path === href || path.startsWith(href + "/");
}

export function Sidebar({ company, demo }: { company: string; demo: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = (onClick?: () => void) => (
    <>
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} onClick={onClick} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.95rem] font-bold", isActive(path, n.href) ? "bg-white text-navy-700" : "text-navy-50 hover:bg-navy-800")}>
          <n.icon size={20} aria-hidden />
          {n.label}
        </Link>
      ))}
      <div className="mt-3 border-t border-navy-500/40 pt-3" />
      {EXTRA.map((n) => (
        <Link key={n.href} href={n.href} onClick={onClick} className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-bold", isActive(path, n.href) ? "bg-white text-navy-700" : "text-navy-100 hover:bg-navy-800")}>
          <n.icon size={18} aria-hidden />
          {n.label}
        </Link>
      ))}
    </>
  );
  return (
    <>
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col bg-navy-700 lg:flex">
        <div className="px-4 py-4">
          <div className="text-lg font-bold text-white">ATF Invoice Manager</div>
          <div className="truncate text-xs text-navy-100">{company || "業務・請求書管理"}</div>
          {demo && <div className="mt-2 rounded bg-yellow-300 px-2 py-1 text-center text-xs font-bold text-yellow-900">デモ版（実データではありません）</div>}
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4">{links()}</nav>
      </aside>
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between bg-navy-700 px-3 text-white lg:hidden">
        <button aria-label="メニューを開く" onClick={() => setOpen(true)} className="rounded p-2 hover:bg-navy-800">
          <Menu />
        </button>
        <div className="font-bold">ATF Invoice Manager{demo && <span className="ml-2 rounded bg-yellow-300 px-1 text-xs text-yellow-900">デモ</span>}</div>
        <span className="w-10" />
      </header>
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div className="w-72 overflow-y-auto bg-navy-700 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-white">メニュー</span>
              <button aria-label="閉じる" onClick={() => setOpen(false)} className="rounded p-2 text-white hover:bg-navy-800">
                <X />
              </button>
            </div>
            <nav className="space-y-0.5">{links(() => setOpen(false))}</nav>
          </div>
          <button aria-label="閉じる" className="flex-1 bg-black/40" onClick={() => setOpen(false)} />
        </div>
      )}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white lg:hidden">
        {MOBILE.map((n) => (
          <Link key={n.href} href={n.href} className={cn("flex flex-col items-center py-2 text-[0.7rem] font-bold", isActive(path, n.href) ? "text-navy-700" : "text-slate-500")}>
            <n.icon size={22} aria-hidden />
            {n.label}
          </Link>
        ))}
        <button onClick={() => setOpen(true)} className="flex flex-col items-center py-2 text-[0.7rem] font-bold text-slate-500">
          <Menu size={22} aria-hidden />
          その他
        </button>
      </nav>
    </>
  );
}
