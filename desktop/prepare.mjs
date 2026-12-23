import { access, cp, mkdir, rm, copyFile, readFile, rename } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimeRoot = join(projectRoot, ".desktop-runtime");
const serverRoot = join(runtimeRoot, "server");
const sourceStandalone = join(projectRoot, ".next", "standalone");

await rm(runtimeRoot, { recursive: true, force: true });
await mkdir(serverRoot, { recursive: true });
// 仅复制运行时入口和依赖，排除本机凭据、工作区数据和历史构建。
for (const entry of ["server.js", "package.json", "node_modules", ".next"]) {
  await cp(join(sourceStandalone, entry), join(serverRoot, entry), { recursive: true, dereference: true });
}
// electron-builder 会把 extraResources 中名为 node_modules 的目录当作应用依赖
// 重新收集，导致 standalone 运行时依赖被过滤。改名后通过 NODE_PATH 加载。
const packagedModules = join(serverRoot, "server_modules");
await rename(join(serverRoot, "node_modules"), packagedModules);
await access(join(packagedModules, "next", "package.json"));
await access(join(packagedModules, "better-sqlite3", "package.json"));
await mkdir(join(serverRoot, ".next"), { recursive: true });
await cp(join(projectRoot, ".next", "static"), join(serverRoot, ".next", "static"), { recursive: true });

const publicDir = join(projectRoot, "public");
try { await cp(publicDir, join(serverRoot, "public"), { recursive: true }); } catch { /* public 目录是可选的 */ }

await mkdir(join(runtimeRoot, "runtime"), { recursive: true });
await copyFile(process.execPath, join(runtimeRoot, "runtime", "node.exe"));

const iconSource = await readFile(join(projectRoot, "src", "app", "icon.svg"));
await mkdir(join(projectRoot, "desktop", "build"), { recursive: true });
await sharp(iconSource).resize(512, 512).png().toFile(join(projectRoot, "desktop", "build", "icon.png"));

console.log(`桌面运行时已准备：${runtimeRoot}`);
