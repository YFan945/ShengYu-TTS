import { closeSync, existsSync, mkdirSync, openSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const url = "http://127.0.0.1:3000";
const outputDir = join(root, "output", "launcher");
const pidFile = join(outputDir, "server.pid");
const logFile = join(outputDir, "server.log");
const nextBin = join(root, "node_modules", "next", "dist", "bin", "next");

function runNpm(args) {
  const command = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "npm";
  const commandArgs = process.platform === "win32" ? ["/d", "/s", "/c", `npm.cmd ${args.join(" ")}`] : args;
  const result = spawnSync(command, commandArgs, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`npm ${args.join(" ")} 执行失败`);
}

function latestModified(path) {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  if (info.isFile()) return info.mtimeMs;
  return readdirSync(path, { withFileTypes: true }).reduce((latest, entry) => {
    if (["node_modules", ".next", "data", "output"].includes(entry.name)) return latest;
    return Math.max(latest, latestModified(join(path, entry.name)));
  }, info.mtimeMs);
}

function buildIsStale() {
  const marker = join(root, ".next", "BUILD_ID");
  if (!existsSync(marker)) return true;
  const builtAt = statSync(marker).mtimeMs;
  const watched = [join(root, "src"), join(root, "package.json"), join(root, "package-lock.json"), join(root, "next.config.ts"), join(root, "tsconfig.json")];
  return watched.some((path) => latestModified(path) > builtAt);
}

async function inspectServer() {
  try {
    const response = await fetch(`${url}/api/health/local`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return "other";
    const body = await response.json();
    return body.app === "shengyu" && body.ready === true ? "shengyu" : "other";
  } catch {
    return "offline";
  }
}

function openBrowser() {
  if (process.env.SHENGYU_LAUNCHER_NO_BROWSER === "1") return;
  if (process.platform === "win32") {
    const child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
    return;
  }
  const child = spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" });
  child.unref();
}

function findListeningPid() {
  if (process.platform !== "win32") return null;
  try {
    const output = execFileSync("netstat.exe", ["-ano", "-p", "tcp"], { encoding: "utf8", windowsHide: true });
    for (const line of output.split(/\r?\n/)) {
      const match = line.trim().match(/^TCP\s+127\.0\.0\.1:3000\s+\S+\s+LISTENING\s+(\d+)$/i);
      if (match) return Number(match[1]);
    }
  } catch {
    return null;
  }
  return null;
}

async function main() {
  process.chdir(root);
  mkdirSync(outputDir, { recursive: true });

  const serverState = await inspectServer();
  if (serverState === "shengyu") {
    console.log("声屿已经在运行，正在打开浏览器……");
    openBrowser();
    return;
  }
  if (serverState === "other") throw new Error("端口 3000 已被其他程序占用，请关闭该程序后重试。");

  if (!existsSync(nextBin)) {
    console.log("首次运行：正在安装依赖，请稍候……");
    runNpm(["install"]);
  }
  if (buildIsStale()) {
    console.log("正在准备最新版本……");
    runNpm(["run", "build"]);
  }

  const logFd = openSync(logFile, "a");
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", "3000"], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", logFd, logFd],
    env: { ...process.env, NODE_ENV: "production" },
  });
  child.unref();
  closeSync(logFd);
  writeFileSync(pidFile, JSON.stringify({ pid: child.pid, root, startedAt: Date.now() }), "utf8");

  process.stdout.write("正在启动声屿");
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const state = await inspectServer();
    if (state === "shengyu") {
      const serverPid = findListeningPid() || child.pid;
      writeFileSync(pidFile, JSON.stringify({ pid: serverPid, root, startedAt: Date.now() }), "utf8");
      console.log("\n启动成功，正在打开浏览器……");
      openBrowser();
      return;
    }
    process.stdout.write(".");
  }
  throw new Error(`服务未能在 30 秒内启动，请查看日志：${logFile}`);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(`\n启动失败：${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
