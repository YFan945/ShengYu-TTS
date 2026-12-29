<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

# 声屿（ShengYu Voice Studio）AI 辅助开发指南

本项目是 **声屿（ShengYu Voice Studio）**，一个支持 **Web / Windows 桌面端（Electron 45）/ Android 原生端** 的本地语音创作台。

## 1. 核心架构与目录

| 路径 | 职责 |
| --- | --- |
| `src/app/` | Next.js 16 App Router 页面（`/`、`/library`、`/history`、`/workspace`、`/settings`）与后端 API（`/api/*`） |
| `src/components/` | 核心前端交互组件：`studio-client.tsx`（三栏创作台）、`script-segments.tsx`（多段/多角色脚本）、`audio-dock-provider.tsx`（底部播放栏）、`library-client.tsx`、`history-client.tsx`、`settings-client.tsx`、`desktop-dialog-host.tsx`（应用内统一弹窗）、`sidebar.tsx` |
| `src/lib/` | 领域逻辑与服务端工具：`mimo.ts`（TTS 上游请求）、`script-dialogue.ts`（YAML 剧本解析/导出/长文本拆分）、`wav-merge.ts`（WAV 重采样、RMS 响度均衡、8ms 淡入淡出混音）、`mp3-encode.ts` / `mp3-decode.ts`、`subtitles.ts`（SRT）、`workspace.ts`（备份恢复）、`request-security.ts`（CSRF / SSRF 防护） |
| `desktop/` | Electron 主进程（`main.cjs`）、预加载桥（`preload.cjs`）、自动更新（`updates.cjs`）、运行时准备脚本（`prepare.mjs`）、NSIS 安装脚本（`installer.nsh`） |
| `mobile/android/` | Android 原生客户端（Java + XML），`MainActivity.java` 为核心入口，`parity-check.ps1` 与 `PARITY_CONTRACT.md` 负责与桌面/Web 端的功能一致性校验 |
| `scripts/release.ps1` | 一键升级版本、全量校验、打包 Windows 安装包与 Android APK、提交打标并发布 GitHub Release 的自动化脚本 |
| `public/` | 静态资源（如左下角版本更新徽章 `update-badge.png`），`desktop/prepare.mjs` 会自动复制到桌面运行时 |

## 2. 常用开发与发布命令

> Windows 默认环境为 PowerShell 5.1，请勿使用 `&&`/`||` 串联命令，改用 `; if ($LASTEXITCODE -eq 0) { ... }`。

```powershell
# 开发与校验
npm run dev                  # 本地开发服务 http://127.0.0.1:3000
npm run typecheck            # TypeScript 类型检查
npm run lint                 # ESLint（必须保持 0 error 0 warning）
npm test                     # Vitest 单元测试（使用本地 mock，不消耗 API 配额）
npm run mobile:android:parity # Android 60 项一致性契约检查

# 构建与预览
npm run build                # Next.js 生产构建（standalone）
npm run desktop:pack         # 打包未压缩桌面预览版到 dist-desktop/win-unpacked/ShengYuVoiceStudio.exe
npm run desktop:dist         # 构建 Windows NSIS 安装包
npm run mobile:android:build # 构建 Android APK

# 自动化发布（含版本升级、校验、双端打包、Git Tag 与 GitHub Release）
npm run release:patch        # 修复 bug / 小功能（升级第 3 位版本号）
npm run release:minor        # 多项功能 / 较大改动（升级第 2 位版本号）
```

## 3. 版本号与发布约定

- **小改动 / Bug 修复**：更新最小版本号（PATCH，如 `0.6.1 -> 0.6.2`）。
- **多项功能 / 较大改动**：更新次版本号（MINOR，如 `0.5.8 -> 0.6.0`）。
- 如用户要求“先查看效果再发布”，仅运行 `npm run desktop:pack` 提供 `dist-desktop/win-unpacked/ShengYuVoiceStudio.exe` 预览，待确认后再执行 `scripts/release.ps1`。
- `scripts/release.ps1` 使用 **UTF-8 with BOM** 编码保存（PowerShell 5.1 识别中文必需），推送时使用 `git -c http.version=HTTP/1.1` 规避 Windows Schannel 断连。

## 4. 产品与视觉规范

- **品牌文案**：用户可见界面中不出现上游引擎“MiMo”字样，统一使用“声屿”或“语音服务 API”；不写多余的防御性提示文案。
- **配色与渐变**：采用浅底/深底到当前主强调色（鸢尾紫 / 海湾蓝 / 森林绿 / 琥珀金）的纯净单色渐变，不使用多色混渐变或液态玻璃效果。
- **三大工作流标签页防冲突**：`globals.css` 中的 `--tab-2` / `--tab-3` 与 Android 端 `styleModeTabs` 会根据当前主题自动错开，确保森林绿、琥珀金主题下三个标签颜色互不撞色。
- **字号缩放补偿**：`globals.css` 通过 `--ui-zoom` 缩放 `body` 并用 `calc(100vw / var(--ui-zoom))` / `calc(100dvh / var(--ui-zoom))` 反向补偿视口尺寸，新增全屏或固定定位元素时需避免直接写死 `100dvh` / `100vw` 导致大字号裁切。
- **设置即时生效**：所有设置项修改后自动持久化，不额外设置“保存按钮”。
- **桌面弹窗统一风格**：桌面端提示/确认框优先通过 `desktop-dialog-host.tsx` 渲染，4 按钮及以上自动 2×2 对称网格，不给默认按钮加 `autoFocus` 聚焦框。

## 5. 关键工程注意事项

1. **Zod 局部更新陷阱**：在 `PATCH /api/settings` 等局部更新接口中，禁止直接对带 `.default(...)` 的 Schema 调用 `.partial()`（Zod 仍会为缺省字段填入默认值并覆盖原有设置）。必须使用纯 `.optional()` Schema 并在合并前过滤 `undefined`。
2. **Electron 45 IPC 帧校验**：`event.senderFrame === mainWindow.webContents.mainFrame` 在 Electron 45 中会误判为 `false`，校验主帧请使用 `event.senderFrame?.parent === null` 配合 `origin` 白名单。
3. **多角色脚本导演词合并**：`src/lib/script-dialogue.ts` 中 `parseStructuredScript` 必须将角色全局导演词与单句括号提示词拼接为 `全局导演词，单句提示词`；左侧角色表通过 `inferRoleBaseDirection` 反推全局默认导演词，编辑全局导演词时保留各句原有括号补充。
4. **多段拼接与混音**：`POST /api/generations/merge` 支持 WAV 与 MP3 片段混拼（MP3 由 `mp3-decode.ts` 解码），并在 `wav-merge.ts` 中执行 RMS 响度均衡（目标约 -16 dBFS，带峰值限幅）与 8ms 首尾淡变。
5. **安全基线**：保持 `request-security.ts` 同源/Referer CSRF 防护、API Base URL 的 SSRF（禁止回环与元数据地址）校验、`.env.local` 换行注入拦截与 `0600` 权限、以及 `next.config.ts` 的 CSP / `X-Frame-Options: DENY` / `Permissions-Policy` 安全响应头。
6. **Android 一致性**：修改核心交互或主题/模式逻辑时，同步更新 `mobile/android/` 并确保 `npm run mobile:android:parity`（60 项）通过。
