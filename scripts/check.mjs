import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";

const root = process.cwd();
const binDir = path.join(root, "node_modules/.bin");
const targets = process.argv.slice(2);

const run = async (command, args) => {
  const child = spawn(path.join(binDir, command), args, {
    stdio: "inherit",
  });
  const [code, signal] = await once(child, "close");
  return code ?? (signal ? 1 : 0);
};

const [lintCode, fmtCode] = await Promise.all([
  run("oxlint", targets),
  run("oxfmt", ["--check", "--no-error-on-unmatched-pattern", ...targets]),
]);

if (lintCode !== 0 || fmtCode !== 0) {
  process.exit(1);
}
