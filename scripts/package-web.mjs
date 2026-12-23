import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8"));
const version = pkg.version || "0.2.0";
const outputDir = join(projectRoot, "dist-web");
const targetZip = join(outputDir, `ShengYu-Web-Source-${version}.zip`);

const rootFiles = [
  "package.json",
  "package-lock.json",
  "next.config.ts",
  "tsconfig.json",
  "vitest.config.ts",
  "eslint.config.mjs",
  "drizzle.config.ts",
  ".env.example",
  "README.md",
  "启动声屿.cmd",
  "停止声屿.cmd",
];

const rootDirs = ["src", "scripts"];

async function collectFiles(dir, out) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(fullPath, out);
    } else if (entry.isFile()) {
      out.push(fullPath);
    }
  }
}

const files = [];
for (const dir of rootDirs) {
  await collectFiles(join(projectRoot, dir), files);
}
for (const file of rootFiles) {
  const fullPath = join(projectRoot, file);
  try {
    const info = await stat(fullPath);
    if (info.isFile()) files.push(fullPath);
  } catch {
    // 跳过可选缺失文件
  }
}

files.sort();
const entries = {};
for (const fullPath of files) {
  const rel = relative(projectRoot, fullPath).replaceAll("\\", "/");
  entries[rel] = new Uint8Array(await readFile(fullPath));
}

await mkdir(outputDir, { recursive: true });
const archive = zipSync(entries, { level: 6 });
await writeFile(targetZip, archive);

const sha256 = createHash("sha256").update(archive).digest("hex").toUpperCase();
console.log(`Web 包：${targetZip}`);
console.log(`文件数：${files.length}`);
console.log(`大小：${(archive.byteLength / 1024).toFixed(1)} KB`);
console.log(`SHA256：${sha256}`);
