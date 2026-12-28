import type { Metadata } from "next";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource-variable/manrope";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { AppPreferences } from "@/components/app-preferences";
import { AudioCompletionProvider } from "@/components/audio-completion-provider";
import { AudioDockProvider } from "@/components/audio-dock-provider";
import { DesktopDialogHost } from "@/components/desktop-dialog-host";

export const metadata: Metadata = {
  title: "声屿 · 语音创作台",
  description: "本地语音创作与多角色配音平台",
};

const visualBootstrapScript = `(function(){try{var raw=localStorage.getItem("shengyu-visual-prefs");var p=raw?JSON.parse(raw):{};var r=document.documentElement;if(p.theme)r.dataset.theme=p.theme;if(p.fontSize)r.dataset.fontSize=p.fontSize;var a=p.appearance;if(a!=="dark"&&a!=="light")a=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";r.dataset.appearance=a;if(localStorage.getItem("shengyu-sidebar-collapsed")==="1")r.dataset.sidebarCollapsed="1";}catch(e){}})();`;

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
            <div className="app-workspace-col">
              <AudioCompletionProvider>
                <AudioDockProvider>
                  <main className="app-main">{children}</main>
                </AudioDockProvider>
              </AudioCompletionProvider>
            </div>
          </div>
          <DesktopDialogHost />
        </AppPreferences>
      </body>
    </html>
  );
}
