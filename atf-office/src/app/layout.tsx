import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/client";

export const metadata: Metadata = { title: "ATF OFFICE", description: "ATF 本部 業務・経営管理システム" };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="font-sans antialiased"><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
