import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "퓨전 회의록 - Meeting Minutes Manager",
  description: "AI-powered meeting minutes management service",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="min-h-screen bg-[var(--background)]">
        {/* Top navigation */}
        <nav className="border-b border-[var(--border)] bg-[var(--background)] sticky top-0 z-50">
          <div className="max-w-6xl mx-auto px-4 flex items-center justify-between h-14">
            <a href="/" className="text-lg font-bold hover:opacity-80 transition">
              퓨전 회의록
            </a>
            <div className="flex items-center gap-4 text-sm">
              <a href="/search" className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition">
                검색
              </a>
              <a href="/upload" className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition">
                업로드
              </a>
              <a href="/settings" className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition">
                설정
              </a>
            </div>
          </div>
        </nav>
        <main className="min-h-[calc(100vh-3.5rem)]">{children}</main>
      </body>
    </html>
  );
}
