const CHECK_DELAY_MS = 15_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

function supportsUpdates({ packaged, platform, installed, portable }) {
  return packaged && platform === "win32" && installed && !portable;
}

function createUpdater({ updater, version, log, showMessage, notifyBackground, isWindowVisible, onStateChange }) {
  let pendingCheck = null;
  let downloadedVersion = null;
  let downloadPercent = null;
  let promptOpen = false;
  let installing = false;
  let stopped = false;
  let currentState = { state: "idle", version, availableVersion: null, percent: null, message: "" };

  function emitState(patch) {
    currentState = { ...currentState, ...patch, version };
    try { onStateChange?.(currentState); } catch { /* ignore */ }
  }

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  updater.logger = {
    info: (message) => log("更新 " + message),
    warn: (message) => log("更新警告 " + message),
    error: (message) => log("更新错误 " + message),
  };

  updater.on("error", (error) => {
    log("更新失败 " + error.message);
    if (installing && !stopped) {
      installing = false;
      downloadedVersion = null;
      emitState({ state: "error", availableVersion: null, percent: null, message: "无法启动更新安装，请重新检查更新" });
      void showMessage({ type: "error", message: "无法启动更新安装。", detail: "请重新检查更新后重试。" });
      return;
    }
    emitState({ state: "error", percent: null, message: "暂时无法检查或下载更新" });
  });
  updater.on("update-available", (info) => {
    downloadPercent = 0;
    emitState({ state: "downloading", availableVersion: info?.version || null, percent: 0, message: "正在下载新版本…" });
  });
  updater.on("download-progress", ({ percent }) => {
    downloadPercent = Math.max(0, Math.min(100, Math.round(percent)));
    emitState({ state: "downloading", percent: downloadPercent, message: "正在下载更新 " + downloadPercent + "%" });
  });

  function installNow() {
    if (stopped || installing || !downloadedVersion) return false;
    installing = true;
    updater.quitAndInstall(true, true);
    return true;
  }

  async function offerInstall() {
    if (stopped || installing || promptOpen || !downloadedVersion) return;
    promptOpen = true;
    try {
      const { response } = await showMessage({
        type: "info",
        message: "声屿 " + downloadedVersion + " 已下载",
        detail: "建议等当前合成完成、草稿保存后再重启安装。也可以稍后点击左下角更新圆环安装。",
        buttons: ["重启并安装", "稍后"],
        defaultId: 1,
        cancelId: 1,
      });
      if (response === 0 && !stopped) {
        installNow();
      }
    } finally {
      promptOpen = false;
    }
  }

  async function check(interactive = false) {
    if (stopped || installing || promptOpen) return;
    if (downloadedVersion) {
      if (interactive) await offerInstall();
      return;
    }
    if (pendingCheck) {
      if (interactive) await showMessage({
        type: "info",
        message: downloadPercent === null ? "正在检查更新…" : "正在下载更新 " + downloadPercent + "%",
        detail: "下载完成后，声屿会提示你重启安装。",
      });
      return;
    }

    try {
      emitState({ state: "checking", percent: null, message: "正在检查更新…" });
      pendingCheck = (async () => {
        const result = await updater.checkForUpdates();
        if (result?.downloadPromise) {
          await result.downloadPromise;
          downloadedVersion = result.updateInfo.version;
        }
        return result;
      })();
      const result = await pendingCheck;
      if (stopped) return;
      if (downloadedVersion) {
        emitState({ state: "downloaded", availableVersion: downloadedVersion, percent: 100, message: "新版本 v" + downloadedVersion + " 已就绪" });
        if (interactive || isWindowVisible()) await offerInstall();
        else notifyBackground(downloadedVersion);
      } else {
        emitState({ state: "up-to-date", availableVersion: null, percent: null, message: "已是最新正式版" });
        if (interactive && result && !result.isUpdateAvailable) {
          await showMessage({ type: "info", message: "已是最新正式版", detail: "当前版本 " + version });
        }
      }
    } catch (error) {
      log("无法完成更新检查 " + error.message);
      emitState({ state: "error", percent: null, message: "暂时无法检查更新" });
      if (interactive && !stopped) await showMessage({
        type: "warning",
        message: "暂时无法检查或下载更新",
        detail: "请确认能访问 GitHub Releases，稍后重试。",
      });
    } finally {
      pendingCheck = null;
      downloadPercent = null;
    }
  }

  const backgroundCheck = () => { void check(); };
  const firstCheck = setTimeout(backgroundCheck, CHECK_DELAY_MS);
  const periodicCheck = setInterval(backgroundCheck, CHECK_INTERVAL_MS);
  firstCheck.unref();
  periodicCheck.unref();

  return {
    check,
    install: installNow,
    getState: () => currentState,
    stop() {
      stopped = true;
      clearTimeout(firstCheck);
      clearInterval(periodicCheck);
    },
  };
}

module.exports = { createUpdater, supportsUpdates };
