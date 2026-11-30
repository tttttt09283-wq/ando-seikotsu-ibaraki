import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/client";

export const metadata: Metadata = { title: "ATF Invoice Manager", description: "ATFサービス 業務・請求書管理システム" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="font-sans antialiased"><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
