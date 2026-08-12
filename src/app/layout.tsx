import type { Metadata } from "next";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource-variable/manrope";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { AppPreferences } from "@/components/app-preferences";

export const metadata: Metadata = {
  title: "声屿 · MiMo 语音创作台",
  description: "基于 Xiaomi MiMo-V2.5-TTS 的本地语音创作平台",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <AppPreferences>
          <div className="app-shell">
            <Sidebar />
            <main className="app-main">{children}</main>
          </div>
        </AppPreferences>
      </body>
    </html>
  );
}
