# 声屿 MiMo Voice Studio - 技术栈总结

## 项目概述

声屿 MiMo Voice Studio 是一个跨平台语音合成工作室，提供三个版本：网页版、桌面版和手机版。三个版本共享核心业务逻辑，但采用不同的技术栈以适应各平台特性。

---

## 1. 网页版 (Web Version)

### 核心技术栈

| 类别 | 技术 | 版本 |
|------|------|------|
| **框架** | Next.js | latest |
| **语言** | TypeScript | latest |
| **UI 库** | React | latest |
| **数据库** | SQLite (better-sqlite3) | latest |
| **ORM** | Drizzle ORM | latest |
| **图标** | Lucide React | latest |
| **字体** | Manrope Variable, Noto Sans SC Variable | ^5.3.0 |
| **校验** | Zod | latest |
| **压缩** | fflate | ^0.8.3 |

### 开发工具

- **构建工具**: Next.js 内置构建系统
- **代码检查**: ESLint + eslint-config-next
- **类型检查**: TypeScript (tsc --noEmit)
- **测试框架**: Vitest
- **E2E 测试**: Playwright CLI (^0.1.18)
- **数据库迁移**: Drizzle Kit

### 部署模式

- **输出模式**: standalone (独立部署)
- **服务器端包**: better-sqlite3 (serverExternalPackages)

### 项目结构

```
src/
├── app/              # Next.js App Router 页面
│   ├── api/          # API 路由
│   ├── history/      # 生成历史页面
│   ├── library/      # 音色库页面
│   ├── settings/     # 设置页面
│   └── workspace/    # 工作区页面
├── components/       # React 组件
└── lib/              # 核心业务逻辑
    ├── db/           # 数据库配置和 schema
    └── *.ts          # 业务模块
```

---

## 2. 桌面版 (Desktop Version)

### 核心技术栈

| 类别 | 技术 | 版本 |
|------|------|------|
| **运行时** | Electron | ^37.2.6 |
| **打包工具** | electron-builder | ^26.0.12 |
| **主进程** | CommonJS (main.cjs) | - |
| **安装包格式** | NSIS / Portable | - |

### 构建配置

- **应用 ID**: com.shengyu.voice-studio
- **产品名称**: ShengYu Voice Studio
- **可执行文件名**: ShengYuVoiceStudio
- **目标平台**: Windows x64
- **安装包类型**:
  - NSIS 安装包 (ShengYu-Setup-{version}.exe)
  - 便携版 (ShengYu-Portable-{version}.exe)

### 架构说明

桌面版基于 Electron 封装，核心架构为：

1. **主进程** (main.cjs): Electron 主进程，负责窗口管理和系统交互
2. **渲染进程**: 加载网页版的 standalone 构建产物
3. **资源打包**:
   - `.desktop-runtime/server`: Next.js 服务端代码
   - `.desktop-runtime/runtime`: 运行时依赖

### 构建流程

```bash
npm run desktop:dist
# 等价于:
npm run build              # 构建 Next.js
npm run desktop:prepare    # 准备桌面版资源
electron-builder           # 打包 Electron 应用
```

---

## 3. 手机版 (Mobile Version)

### 核心技术栈

| 类别 | 技术 | 版本/配置 |
|------|------|-----------|
| **平台** | Android | - |
| **语言** | Java | 17 |
| **最低 SDK** | API 29 | Android 10 |
| **目标 SDK** | API 36 | Android 15 |
| **编译 SDK** | API 36 | - |
| **构建系统** | Gradle | - |
| **应用包名** | com.shengyu.voicestudio | - |

### 原生组件

| 组件 | 功能 |
|------|------|
| **MainActivity.java** | 主 Activity，加载 WebView 展示网页版内容 |
| **WavRecorder.java** | 原生 WAV 音频录制 |
| **AudioNormalizer.java** | 音频归一化处理 |
| **MobileStore.java** | 移动端存储管理 |
| **VoiceCatalog.java** | 音色目录管理 |
| **WorkspaceArchive.java** | 工作区归档 |

### 权限配置

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
```

### 架构说明

手机版采用 **Hybrid App** 架构：

1. **原生外壳**: Android 原生应用，提供系统级功能
2. **WebView**: 加载并展示网页版界面
3. **原生桥接**: 通过 Java 代码实现音频录制、文件管理等原生功能

### 构建流程

```bash
# 设置 Android SDK
npm run mobile:android:setup

# 构建 APK
npm run mobile:android:build

# 功能一致性检查
npm run mobile:android:parity
```

---

## 技术栈对比总结

| 特性 | 网页版 | 桌面版 | 手机版 |
|------|--------|--------|--------|
| **核心技术** | Next.js + React | Electron | Android Native + WebView |
| **开发语言** | TypeScript | JavaScript (CJS) | Java |
| **UI 框架** | React | React (via WebView) | Android XML + WebView |
| **数据存储** | SQLite | SQLite (同网页版) | 本地文件 + WebView 存储 |
| **分发方式** | 服务器部署 | NSIS 安装包 / 便携版 | APK |
| **跨平台能力** | 浏览器 | Windows | Android |
| **原生功能** | 无 | 窗口管理 | 音频录制、文件管理 |
| **版本** | 0.2.0 | 0.2.0 | 0.2.0 |

---

## 共享技术

三个版本共享以下核心模块：

- **业务逻辑**: `src/lib/` 下的 TypeScript 模块
- **数据库 Schema**: Drizzle ORM 定义
- **API 接口**: Next.js API Routes
- **UI 组件**: React 组件库

这种架构设计使得核心业务逻辑可以在三个版本间复用，同时各版本可以根据平台特性进行针对性优化。
