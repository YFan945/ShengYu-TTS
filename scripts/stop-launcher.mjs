import { existsSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pidFile = join(root, "output", "launcher", "server.pid");

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function isShengyuRunning() {
  try {
    const response = await fetch("http://127.0.0.1:3000/api/health/local", { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return false;
    const body = await response.json();
    return body.app === "shengyu" && body.ready === true;
  } catch {
    return false;
  }
}

if (!existsSync(pidFile)) {
  console.log("没有发现由启动器运行的声屿服务。");
} else {
  try {
    const record = JSON.parse(readFileSync(pidFile, "utf8"));
    if (!Number.isInteger(record.pid) || record.pid <= 0 || record.root !== root) throw new Error("启动记录无效");

    if (!(await isShengyuRunning())) {
      rmSync(pidFile, { force: true });
      throw new Error("声屿服务已经停止，已清理过期启动记录");
    }
    try { process.kill(record.pid, 0); } catch { throw new Error("启动记录中的进程已经不存在"); }

    if (process.platform === "win32") {
      const result = spawnSync("taskkill.exe", ["/PID", String(record.pid), "/T", "/F"], { stdio: "inherit", windowsHide: true });
      if (result.status !== 0) throw new Error("停止进程失败");
    } else {
      process.kill(record.pid, "SIGTERM");
    }
    rmSync(pidFile, { force: true });
    console.log("声屿已停止。");
  } catch (error) {
    fail(`停止失败：${error instanceof Error ? error.message : String(error)}`);
  }
}
