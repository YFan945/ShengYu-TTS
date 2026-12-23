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

const visualBootstrapScript = `(function(){try{var raw=localStorage.getItem("shengyu-visual-prefs");var p=raw?JSON.parse(raw):{};var r=document.documentElement;if(p.theme)r.dataset.theme=p.theme;if(p.fontSize)r.dataset.fontSize=p.fontSize;var a=p.appearance;if(a!=="dark"&&a!=="light")a=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";r.dataset.appearance=a;}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: visualBootstrapScript }} />
      </head>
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
