"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Home, AlertTriangle, ClipboardList, Receipt, HardHat, Users, Wallet, BadgeJapaneseYen, FileText, Landmark, BarChart3, PiggyBank, Lock, RefreshCw, Download, Settings, Menu, X, CalendarDays, Building2 } from "lucide-react";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "ホーム", icon: Home },
  { href: "/conflicts", label: "確認が必要な変更", icon: AlertTriangle },
  { href: "/reports", label: "日報・人工", icon: ClipboardList },
  { href: "/expenses", label: "経費・立替", icon: Receipt },
  { href: "/projects", label: "現場", icon: HardHat },
  { href: "/schedules", label: "現場予定", icon: CalendarDays },
  { href: "/staff", label: "スタッフ", icon: Users },
  { href: "/payroll", label: "人件費", icon: Wallet },
  { href: "/revenue", label: "売上", icon: BadgeJapaneseYen },
  { href: "/invoices", label: "請求書", icon: FileText },
  { href: "/payments", label: "入金", icon: Landmark },
  { href: "/pl", label: "経営分析（PL）", icon: BarChart3 },
  { href: "/cash", label: "資金繰り", icon: PiggyBank },
  { href: "/closing", label: "月締め", icon: Lock },
  { href: "/clients", label: "取引先", icon: Building2 },
  { href: "/sync", label: "スプレッドシート連携", icon: RefreshCw },
  { href: "/export", label: "データ出力・取込", icon: Download },
  { href: "/settings", label: "設定", icon: Settings },
];

export function Nav({ user, badges }: { user: { displayName: string; role: string }; badges: Record<string, number> }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = (
    <nav className="space-y-0.5">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        const b = badges[n.href];
        return (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.95rem] font-bold", active ? "bg-white text-navy-700" : "text-navy-50 hover:bg-navy-800")}>
            <n.icon size={20} aria-hidden />
            <span className="flex-1">{n.label}</span>
            {b ? <span className="rounded-full bg-orange-500 px-2 text-xs text-white">{b}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
  const head = (
    <div className="px-3 pb-3">
      <div className="text-lg font-bold text-white">ATF OFFICE</div>
      <div className="text-xs text-navy-100">本部 業務・経営管理</div>
      <div className="mt-2 text-xs text-navy-100">{user.displayName}（{user.role === "admin" ? "管理者" : "経理担当"}）</div>
      <form action="/logout" method="post"><button className="mt-1 text-xs text-navy-100 underline">ログアウト</button></form>
    </div>
  );
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto bg-navy-700 py-4 lg:flex">{head}<div className="px-2">{links}</div></aside>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 bg-navy-700 px-3 text-white lg:hidden">
        <button aria-label="メニューを開く" onClick={() => setOpen(true)} className="rounded p-2"><Menu /></button>
        <span className="font-bold">ATF OFFICE</span>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div className="w-72 overflow-y-auto bg-navy-700 py-3">
            <div className="flex justify-end px-2"><button aria-label="閉じる" onClick={() => setOpen(false)} className="p-2 text-white"><X /></button></div>
            {head}<div className="px-2">{links}</div>
          </div>
          <button aria-label="閉じる" className="flex-1 bg-black/40" onClick={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
