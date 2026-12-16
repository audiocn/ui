// Runs inside a Walzer checkout (its tsx and dependencies), started by
// scripts/build-walzer-songs.mjs. Compiles one `.music.js` song with Walzer's own
// compiler, prepares its score against Walzer's bundled samples and prints a JSON
// description on stdout. The compiler never reaches the browser: only its output does.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [walzerDir, songPath] = process.argv.slice(2);
if (!(walzerDir && songPath)) {
  throw new Error("Usage: compile-song.mts <walzer-dir> <song.music.js>");
}

const program = await import(
  pathToFileURL(path.join(walzerDir, "scripts/program.ts")).href
);
const compiled = program.compileCode(await readFile(songPath, "utf-8"));
const prepared = await program.nodePrepared(compiled);

const failed = Object.keys(prepared.failed);
if (failed.length > 0) {
  throw new Error(`Samples that did not load: ${failed.join(", ")}`);
}

process.stdout.write(
  JSON.stringify({
    score: prepared.score,
    sources: compiled.sources,
    warnings: compiled.warnings,
  })
);
