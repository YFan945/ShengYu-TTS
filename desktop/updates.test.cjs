const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createUpdater, supportsUpdates } = require("./updates.cjs");

function setup(t, checkForUpdates, isWindowVisible = true) {
  const updater = new EventEmitter();
  const messages = [];
  const notifications = [];
  const installs = [];
  let response = 1;
  updater.checkForUpdates = checkForUpdates;
  updater.quitAndInstall = (...args) => installs.push(args);
  const controller = createUpdater({
    updater,
    version: "0.4.0",
    log() {},
    showMessage: async (options) => { messages.push(options); return { response }; },
    notifyBackground: (version) => notifications.push(version),
    isWindowVisible: () => isWindowVisible,
  });
  t.after(() => controller.stop());
  return { updater, controller, messages, notifications, installs, confirm: () => { response = 0; } };
}

test("only installed Windows packages check for updates", () => {
  const installed = { packaged: true, platform: "win32", installed: true, portable: false };
  assert.equal(supportsUpdates(installed), true);
  assert.equal(supportsUpdates({ ...installed, packaged: false }), false);
  assert.equal(supportsUpdates({ ...installed, platform: "linux" }), false);
  assert.equal(supportsUpdates({ ...installed, installed: false }), false);
  assert.equal(supportsUpdates({ ...installed, portable: true }), false);
});

test("a background download waits for confirmation and can be installed from the menu later", async (t) => {
  let requests = 0;
  let finishDownload;
  const downloadPromise = new Promise((resolve) => { finishDownload = resolve; });
  const state = setup(t, async () => {
    requests++;
    return { isUpdateAvailable: true, updateInfo: { version: "0.4.1" }, downloadPromise };
  }, false);
  const progress = state.controller.check();
  state.updater.emit("update-available");
  state.updater.emit("download-progress", { percent: 33.4 });
  await state.controller.check(true);
  assert.equal(state.messages[0].message, "正在下载更新 33%");
  assert.equal(requests, 1);
  assert.equal(state.updater.autoInstallOnAppQuit, false);
  assert.equal(state.updater.allowDowngrade, false);
  assert.equal(state.updater.allowPrerelease, false);
  assert.equal(state.updater.disableWebInstaller, true);
  finishDownload();
  await progress;
  assert.deepEqual(state.notifications, ["0.4.1"]);
  assert.deepEqual(state.installs, []);
  await state.controller.check(true);
  assert.equal(state.messages.at(-1).defaultId, 1);
  assert.deepEqual(state.installs, []);
  state.confirm();
  await state.controller.check(true);
  assert.deepEqual(state.installs, [[true, true]]);
  assert.equal(requests, 1);
});

test("a failed check is retryable and an up-to-date result is reported manually", async (t) => {
  let offline = true;
  const state = setup(t, async () => {
    if (offline) throw new Error("offline");
    return { isUpdateAvailable: false, updateInfo: { version: "0.4.0" } };
  });
  await state.controller.check();
  assert.deepEqual(state.messages, []);
  await state.controller.check(true);
  assert.equal(state.messages[0].type, "warning");
  offline = false;
  await state.controller.check(true);
  assert.equal(state.messages.at(-1).message, "已是最新正式版");
});

test("a failed install clears downloadedVersion so subsequent manual check re-checks", async (t) => {
  let checks = 0;
  const state = setup(t, async () => {
    checks++;
    return { isUpdateAvailable: true, updateInfo: { version: "0.4.2" }, downloadPromise: Promise.resolve() };
  }, false);
  await state.controller.check();
  assert.equal(checks, 1);
  assert.equal(state.controller.install(), true);
  state.updater.emit("error", new Error("installer missing"));
  assert.equal(state.controller.getState().availableVersion, null);
  await state.controller.check(true);
  assert.equal(checks, 2);
});
