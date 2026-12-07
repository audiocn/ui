import { execFileSync } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const binDir = path.join(root, "node_modules/.bin");
const sourceMarker = path.join(root, ".source/server.ts");
const sourceConfig = path.join(root, "source.config.ts");
const docsDir = path.join(root, "content/docs");

const newestMtimeMs = async (dir) => {
  const entries = await readdir(dir, { withFileTypes: true });
  const mtimes = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return await newestMtimeMs(fullPath);
      }
      const info = await stat(fullPath);
      return info.mtimeMs;
    })
  );
  let newest = 0;
  for (const value of mtimes) {
    if (value > newest) {
      newest = value;
    }
  }
  return newest;
};

const needsMdxRegen = async () => {
  try {
    const [markerStat, configStat, docsNewest] = await Promise.all([
      stat(sourceMarker),
      stat(sourceConfig),
      newestMtimeMs(docsDir),
    ]);
    return markerStat.mtimeMs < Math.max(configStat.mtimeMs, docsNewest);
  } catch {
    return true;
  }
};

const run = (command, args) => {
  try {
    execFileSync(path.join(binDir, command), args, { stdio: "inherit" });
  } catch (error) {
    process.exit(typeof error?.status === "number" ? error.status : 1);
  }
};

if (await needsMdxRegen()) {
  run("fumadocs-mdx", []);
}

run("tsc", ["--noEmit", ...process.argv.slice(2)]);
