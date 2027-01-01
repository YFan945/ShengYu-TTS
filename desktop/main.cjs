const { app, autoUpdater: electronAutoUpdater, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, nativeTheme, shell } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { createServer } = require("node:net");
const { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, renameSync, statSync } = require("node:fs");
const { userInfo } = require("node:os");
const path = require("node:path");
const http = require("node:http");
const MIMO_CONSOLE_URL = "https://mimo.mi.com/platform/console/api-keys";
const { createUpdater, supportsUpdates } = require("./updates.cjs");

function readDataLocationFile(locationFile) {
  const buf = readFileSync(locationFile);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString("utf16le").replace(/[\r\n\0]+$/g, "").trim();
  }
  return buf.toString("utf8").replace(/^\uFEFF/, "").trim();
}

function configureUserDataPath() {
  const environmentPath = process.env.SHENGYU_USER_DATA_DIR?.trim();
  const locationFile = path.join(path.dirname(process.execPath), "data-location.txt");
  let configuredPath = environmentPath;
  if (!configuredPath && existsSync(locationFile)) configuredPath = readDataLocationFile(locationFile);
  if (!configuredPath) configuredPath = path.join(process.env.APPDATA || app.getPath("appData"), "ShengYuVoiceStudio");
  if (!path.isAbsolute(configuredPath)) return;

  // 规范化路径并检查是否为磁盘根目录
  const normalizedPath = path.normalize(configuredPath);
  const pathRoot = path.parse(normalizedPath).root;
  if (normalizedPath === pathRoot || normalizedPath === pathRoot.slice(0, -1)) {
    // 路径是磁盘根目录（如 D:\ 或 D:），回退到默认位置
    configuredPath = path.join(process.env.APPDATA || app.getPath("appData"), "ShengYuVoiceStudio");
  }

  try {
    mkdirSync(configuredPath, { recursive: true });
    app.setPath("userData", configuredPath);
  } catch {
    // 如果创建失败，尝试使用默认位置
    const fallbackPath = path.join(process.env.APPDATA || app.getPath("appData"), "ShengYuVoiceStudio");
    if (configuredPath !== fallbackPath) {
      try {
        mkdirSync(fallbackPath, { recursive: true });
        app.setPath("userData", fallbackPath);
      } catch {
        // 最后的回退：不设置自定义路径，使用 Electron 默认位置
      }
    }
  }
}

configureUserDataPath();
app.setName("ShengYu Voice Studio");
if (process.platform === "win32") app.setAppUserModelId("com.shengyu.voice-studio");

const desktopToken = randomBytes(32).toString("hex");
let mainWindow = null;
let serverProcess = null;
let tray = null;
let quitting = false;
let closePromptOpen = false;
let updates = null;
let dialogHostReady = false;
let dialogSeq = 0;
const pendingDialogs = new Map();
const dialogReadyWaiters = [];

function markDialogHostReady() {
  dialogHostReady = true;
  while (dialogReadyWaiters.length) {
    const resolve = dialogReadyWaiters.shift();
    resolve?.(true);
  }
}

function waitForDialogHost(timeoutMs = 1500) {
  if (dialogHostReady) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = dialogReadyWaiters.indexOf(done);
      if (idx >= 0) dialogReadyWaiters.splice(idx, 1);
      resolve(false);
    }, timeoutMs);
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    dialogReadyWaiters.push(done);
  });
}

function settlePendingDialogs() {
  for (const [id, entry] of pendingDialogs.entries()) {
    pendingDialogs.delete(id);
    entry.resolve({ response: entry.cancelId, checkboxChecked: false });
  }
}

async function isRendererDialogReady() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (dialogHostReady) return true;
  try {
    const ready = await mainWindow.webContents.executeJavaScript("Boolean(window.__shengyuDialogHostReady)", true);
    if (ready) {
      markDialogHostReady();
      return true;
    }
  } catch { /* ignore */ }
  return waitForDialogHost(1500);
}

async function showAppDialog(options) {
  const buttons = Array.isArray(options.buttons) && options.buttons.length > 0 ? options.buttons : ["知道了"];
  const defaultId = typeof options.defaultId === "number" ? options.defaultId : 0;
  const cancelId = typeof options.cancelId === "number" ? options.cancelId : buttons.length - 1;
  const ready = await isRendererDialogReady();
  if (!mainWindow || mainWindow.isDestroyed() || !ready) {
    return mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, { ...options, buttons, defaultId, cancelId })
      : dialog.showMessageBox({ ...options, buttons, defaultId, cancelId });
  }
  showMainWindow();
  const id = ++dialogSeq;
  return new Promise((resolve) => {
    pendingDialogs.set(id, { resolve, cancelId });
    mainWindow.webContents.send("desktop-dialog-open", {
      id,
      type: options.type || "info",
      title: options.title || "声屿",
      message: options.message || "",
      detail: options.detail || "",
      buttons,
      defaultId,
      cancelId,
      dangerId: typeof options.dangerId === "number" ? options.dangerId : -1,
      checkboxLabel: options.checkboxLabel || "",
    });
  });
}

const MAX_LOG_BYTES = 2 * 1024 * 1024;

function log(message) {
  try {
    const file = path.join(app.getPath("userData"), "desktop-server.log");
    try {
      if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) {
        renameSync(file, `${file}.1`);
      }
    } catch { /* 轮转失败不影响继续写日志 */ }
    appendFileSync(file, `[${new Date().toISOString()}] ${message}\n`, "utf8");
  } catch {
    // 日志失败不能阻止应用启动。
  }
}

function readDesktopSettings() {
  try {
    const file = path.join(app.getPath("userData"), "app-settings.json");
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function saveDesktopSettings(patch) {
  const file = path.join(app.getPath("userData"), "app-settings.json");
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const settings = { ...readDesktopSettings(), ...patch };
  writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  renameSync(temp, file);
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showAudioNotification(title, body) {
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title,
    body,
    icon: path.join(__dirname, "build", "icon.png"),
  });
  notification.on("click", showMainWindow);
  notification.on("failed", (_event, error) => log("音频完成通知发送失败：" + error));
  notification.show();
}

function ensureTray() {
  if (tray) return tray;
  const icon = nativeImage.createFromPath(path.join(__dirname, "build", "icon.png")).resize({ width: 20, height: 20 });
  tray = new Tray(icon);
  tray.setToolTip("ShengYu Voice Studio");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "打开声屿", click: showMainWindow },
    ...(updates ? [{ label: "检查更新", click: checkForDesktopUpdates }] : []),
    { type: "separator" },
    { label: "完全退出", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showMainWindow);
  tray.on("balloon-click", checkForDesktopUpdates);
  return tray;
}

async function handleWindowClose() {
  if (!mainWindow || closePromptOpen) return;
  const behavior = readDesktopSettings().closeBehavior || "ask";
  if (behavior === "background") {
    ensureTray();
    mainWindow.hide();
    return;
  }
  if (behavior === "exit") {
    quitting = true;
    app.quit();
    return;
  }

  closePromptOpen = true;
  let result;
  try {
    result = await showAppDialog({
      type: "question",
      title: "关闭 ShengYu Voice Studio",
      message: "关闭窗口后要如何运行？",
      detail: "后台运行会保留系统托盘图标和本地服务；完全退出会停止当前后台活动。",
      buttons: ["后台运行", "完全退出", "取消"],
      defaultId: 0,
      dangerId: 1,
      cancelId: 2,
      checkboxLabel: "记住我的选择，可在设置中修改",
    });
  } finally {
    closePromptOpen = false;
  }
  if (result.response === 2) return;
  const nextBehavior = result.response === 0 ? "background" : "exit";
  if (result.checkboxChecked) {
    try { saveDesktopSettings({ closeBehavior: nextBehavior }); } catch (error) { log(`保存关闭偏好失败：${error.message}`); }
  }
  if (nextBehavior === "background") {
    ensureTray();
    mainWindow?.hide();
  } else {
    quitting = true;
    app.quit();
  }
}

function parseEnvFile(file) {
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    if (key !== "MIMO_API_KEY" && key !== "MIMO_API_BASE") continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

function restrictSecretFilePermissions(file) {
  if (process.platform !== "win32") return;
  try {
    const { username } = userInfo();
    if (!username) return;
    const principal = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
    execFileSync(
      "icacls",
      [file, "/inheritance:r", "/grant:r", `${principal}:(R,W)`, "*S-1-5-18:(F)", "*S-1-5-32-544:(F)"],
      { windowsHide: true, timeout: 5000, stdio: "ignore" },
    );
  } catch {
    // 非 NTFS 磁盘或受限环境下不阻断启动。
  }
}

function loadLocalConfiguration() {
  const userConfig = path.join(app.getPath("userData"), ".env.local");
  if (!existsSync(userConfig)) {
    writeFileSync(userConfig, [
      "# 声屿桌面应用本机配置",
      "MIMO_API_KEY=",
      "MIMO_API_BASE=https://api.xiaomimimo.com/v1",
      "",
    ].join("\r\n"), { encoding: "utf8", mode: 0o600 });
  }
  restrictSecretFilePermissions(userConfig);
  parseEnvFile(userConfig);
  if (!app.isPackaged) {
    parseEnvFile(path.join(process.cwd(), ".env.local"));
    parseEnvFile(path.join(process.cwd(), ".env"));
  }
  return userConfig;
}

function checkForDesktopUpdates() {
  showMainWindow();
  void updates?.check(true);
}

function configureDesktopUpdates() {
  if (!supportsUpdates({
    packaged: app.isPackaged,
    platform: process.platform,
    installed: existsSync(path.join(path.dirname(process.execPath), "data-location.txt")),
    portable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR),
  })) return;

  const { autoUpdater } = require("electron-updater");
  autoUpdater.installDirectory = path.dirname(process.execPath);
  updates = createUpdater({
    updater: autoUpdater,
    version: app.getVersion(),
    log,
    isWindowVisible: () => Boolean(mainWindow?.isVisible() && !mainWindow.isMinimized()),
    showMessage: (options) => showAppDialog({ title: "声屿软件更新", ...options }),
    notifyBackground: (version) => ensureTray().displayBalloon({
      title: "声屿更新已下载",
      content: version + " 已就绪。点击通知或左下角更新圆环进行安装。",
    }),
    onStateChange: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("update-status", state);
      }
    },
  });
  // Electron closes windows before its normal before-quit event during an update.
  electronAutoUpdater.on("before-quit-for-update", () => { quitting = true; });
}

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      if (!address || typeof address === "string") return reject(new Error("无法分配本地端口"));
      const port = address.port;
      probe.close(() => resolve(port));
    });
  });
}

function waitForServer(url, proc, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let settled = false;
    let retryTimer = null;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (retryTimer) clearTimeout(retryTimer);
      proc?.off("exit", onEarlyExit);
      proc?.off("error", onEarlyError);
      if (err) reject(err);
      else resolve();
    };
    const onEarlyExit = (code) => finish(new Error(`本地服务提前退出（代码 ${code ?? "未知"}）`));
    const onEarlyError = (error) => finish(new Error(`本地服务启动失败：${error.message}`));
    proc?.once("exit", onEarlyExit);
    proc?.once("error", onEarlyError);

    const check = () => {
      if (settled) return;
      const nonce = randomBytes(16).toString("hex");
      const expectedProof = Buffer.from(createHmac("sha256", desktopToken).update(nonce).digest("hex"), "utf8");
      const request = http.get(`${url}?nonce=${nonce}`, (response) => {
        response.setEncoding("utf8");
        let body = "";
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 4096) request.destroy();
        });
        response.on("end", () => {
          if (response.statusCode === 200) {
            try {
              const health = JSON.parse(body);
              const actualProof = typeof health.proof === "string" ? Buffer.from(health.proof, "utf8") : null;
              if (
                health.app === "shengyu" &&
                health.ready === true &&
                actualProof &&
                actualProof.length === expectedProof.length &&
                timingSafeEqual(actualProof, expectedProof)
              ) {
                return finish();
              }
            } catch { /* Wait until the expected local server is ready. */ }
          }
          retry();
        });
      });
      request.setTimeout(1500, () => request.destroy());
      request.on("error", retry);
    };
    const retry = () => {
      if (settled) return;
      if (Date.now() - started >= timeoutMs) return finish(new Error("本地服务启动超时"));
      retryTimer = setTimeout(check, 250);
    };
    check();
  });
}

async function startLocalServer() {
  const port = await reservePort();
  const runtimeRoot = app.isPackaged ? process.resourcesPath : path.join(process.cwd(), ".desktop-runtime");
  const nodeExecutable = path.join(runtimeRoot, "runtime", "node.exe");
  const serverEntry = path.join(runtimeRoot, "server", "server.js");
  if (!existsSync(nodeExecutable) || !existsSync(serverEntry)) throw new Error("桌面运行文件不完整，请重新安装声屿");

  const dataRoot = path.join(app.getPath("userData"), "data");
  mkdirSync(dataRoot, { recursive: true });
  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    SHENGYU_DATA_DIR: dataRoot,
    SHENGYU_USER_DATA_DIR: app.getPath("userData"),
    SHENGYU_DESKTOP_TOKEN: desktopToken,
    NODE_PATH: [path.join(runtimeRoot, "server", "server_modules"), process.env.NODE_PATH].filter(Boolean).join(path.delimiter),
  };
  let started = false;
  serverProcess = spawn(nodeExecutable, [serverEntry], {
    cwd: path.dirname(serverEntry),
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.on("data", (chunk) => log(chunk.toString().trimEnd()));
  serverProcess.stderr.on("data", (chunk) => log(`ERROR ${chunk.toString().trimEnd()}`));
  serverProcess.once("error", (error) => {
    log(`本地服务进程错误：${error.message}`);
    serverProcess = null;
  });
  serverProcess.once("exit", (code) => {
    log(`本地服务已退出，代码 ${code}`);
    serverProcess = null;
    if (started && !quitting) {
      const targetWindow = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
      const boxOptions = {
        type: "error",
        title: "声屿本地服务已停止",
        message: "本地语音服务意外退出，请重新启动声屿。",
        detail: `退出代码：${code ?? "未知"}`,
        buttons: ["退出应用"],
      };
      const showBox = targetWindow
        ? dialog.showMessageBox(targetWindow, boxOptions)
        : dialog.showMessageBox(boxOptions);
      void showBox.finally(() => {
        quitting = true;
        app.quit();
      });
    }
  });
  const url = "http://127.0.0.1:" + port;
  await waitForServer(url + "/api/health/local", serverProcess);
  started = true;
  return url;
}

function stopLocalServer() {
  if (!serverProcess) return;
  serverProcess.kill();
  serverProcess = null;
}

async function createWindow() {
  const configFile = loadLocalConfiguration();
  const url = await startLocalServer();
  Menu.setApplicationMenu(null);
  const appearance = readDesktopSettings().appearance || "auto";
  const initialDark = appearance === "dark" || (appearance !== "light" && nativeTheme.shouldUseDarkColors);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 390,
    minHeight: 680,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: initialDark ? "#0D0F14" : "#F8F9FB",
    title: "ShengYu Voice Studio",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const isTrustedRendererEvent = (event) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (event.sender !== mainWindow.webContents) return false;
    if (!event.senderFrame || event.senderFrame.parent !== null) return false;
    try {
      return new URL(event.senderFrame.url).origin === url;
    } catch {
      return false;
    }
  };
  ipcMain.on("audio-complete", (event, title, body, options) => {
    if (!isTrustedRendererEvent(event)) return;
    if (typeof title !== "string" || typeof body !== "string") return;
    const force = Boolean(options && typeof options === "object" && options.force);
    const mode = readDesktopSettings().notificationMode || "background";
    if (!force) {
      if (mode === "never") return;
      const inForeground = mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused();
      if (mode === "background" && inForeground) return;
    }
    showAudioNotification(title.slice(0, 60), body.slice(0, 180));
  });
  ipcMain.handle("get-app-info", (event) => {
    if (!isTrustedRendererEvent(event)) return null;
    return {
      version: app.getVersion(),
      supportsUpdates: Boolean(updates),
      updateState: updates ? updates.getState() : { state: "idle", version: app.getVersion(), availableVersion: null, percent: null, message: "" },
    };
  });
  ipcMain.on("check-updates", (event) => {
    if (!isTrustedRendererEvent(event)) return;
    void updates?.check(true);
  });
  ipcMain.on("install-update", (event) => {
    if (!isTrustedRendererEvent(event)) return;
    updates?.install();
  });
  ipcMain.on("desktop-dialog-ready", (event) => {
    if (!isTrustedRendererEvent(event)) return;
    markDialogHostReady();
  });
  ipcMain.on("desktop-dialog-response", (event, id, payload) => {
    if (!isTrustedRendererEvent(event)) return;
    const entry = pendingDialogs.get(id);
    if (!entry) return;
    pendingDialogs.delete(id);
    entry.resolve({
      response: typeof payload?.response === "number" ? payload.response : entry.cancelId,
      checkboxChecked: Boolean(payload?.checkboxChecked),
    });
  });
  const keepLocal = (event, target) => {
    try {
      if (new URL(event.url || target).origin === url) return;
    } catch { /* Block invalid navigation targets. */ }
    event.preventDefault();
  };
  mainWindow.webContents.on("will-navigate", keepLocal);
  mainWindow.webContents.on("will-redirect", keepLocal);
  mainWindow.webContents.on("did-start-navigation", (_event, _navUrl, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      dialogHostReady = false;
      settlePendingDialogs();
    }
  });
  mainWindow.webContents.on("render-process-gone", () => {
    dialogHostReady = false;
    settlePendingDialogs();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      const parsed = new URL(target);
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) {
        void shell.openExternal(parsed.toString());
      }
    } catch { /* Ignore invalid external URLs. */ }
    return { action: "deny" };
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    void handleWindowClose();
  });
  mainWindow.on("closed", () => {
    dialogHostReady = false;
    settlePendingDialogs();
    mainWindow = null;
  });
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: [`${url}/*`] },
    (details, callback) => {
      details.requestHeaders["X-ShengYu-Desktop-Token"] = desktopToken;
      callback({ requestHeaders: details.requestHeaders });
    },
  );
  configureDesktopUpdates();
  await mainWindow.loadURL(url);
  if (!process.env.MIMO_API_KEY) {
    const result = await showAppDialog({
      type: "info",
      title: "配置语音服务 API Key",
      message: "声屿已经可以使用，但生成真实音频前需要配置语音服务 API Key。",
      detail: "可在 API 控制台登录并创建密钥，再回到声屿设置粘贴保存。",
      buttons: ["前往设置", "前往 API 控制台", "打开配置文件位置", "稍后配置"],
      defaultId: 0,
      cancelId: 3,
    });
    if (result.response === 0 || result.response === 1) {
      if (result.response === 1) {
        await shell.openExternal(MIMO_CONSOLE_URL).catch(() => {
          void showAppDialog({ type: "error", title: "无法打开 API 控制台", message: "请手动在浏览器访问下方地址", detail: MIMO_CONSOLE_URL, buttons: ["知道了"], defaultId: 0, cancelId: 0 });
        });
      }
      await mainWindow?.loadURL(url + "/settings");
    }
    if (result.response === 2) shell.showItemInFolder(configFile);
  }
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
else {
  app.on("second-instance", () => {
    showMainWindow();
  });
  app.whenReady().then(createWindow).catch((error) => {
    log(error instanceof Error ? error.stack || error.message : String(error));
    dialog.showErrorBox("声屿无法启动", error instanceof Error ? error.message : "桌面应用启动失败");
    app.quit();
  });
}

app.on("activate", showMainWindow);
app.on("before-quit", () => { quitting = true; updates?.stop(); stopLocalServer(); tray?.destroy(); tray = null; });
app.on("window-all-closed", () => { if (quitting) app.quit(); });
