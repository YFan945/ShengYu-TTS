import { readdir, realpath, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repository = await realpath(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const expected = join(repository, ".next", "standalone");
const output = await realpath(expected);
if (output !== expected) throw new Error("Standalone output is outside the project build directory.");

// Next copies dotenv files separately from its route file tracing.
const runtimeEntries = new Set([".next", "node_modules", "src", "package.json", "server.js"]);
for (const entry of await readdir(output)) {
  if (runtimeEntries.has(entry)) continue;
  const target = join(output, entry);
  if (dirname(target) !== output) throw new Error("Refusing to remove a path outside standalone output.");
  await rm(target, { force: true, recursive: true });
}
