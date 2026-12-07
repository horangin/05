import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "목표 플래너",
  description: "1년 목표 > 주간 계획 > 일일 할 일 계층 할 일 관리",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <Providers>
          <div className="shell">
            <Nav />
            <main className="container">{children}</main>
          </div>
        </Providers>
      </body>
    </html>
  );
}
