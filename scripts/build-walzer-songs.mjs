// Builds the mix set's Walzer assets into public/walzer/ from a Walzer checkout at the
// pinned commit (lib/walzer/pin.json). The output is committed, so `pnpm build` never
// needs Walzer: run this only to change the pin or the songs.
//
//   node scripts/build-walzer-songs.mjs --walzer ~/src/walzer
//
// The checkout must be at the pinned commit with its dependencies installed (`npm ci`).
// Each song in scripts/walzer/songs/ is compiled with Walzer's own compiler; the browser
// gets only the compiled score, the samples it uses, the engine and the notices.
import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "public/walzer");
const songsDir = path.join(root, "scripts/walzer/songs");
const compileScript = path.join(root, "scripts/walzer/compile-song.mts");
/**
 * Sample licences that need nothing from us. MIT samples (FluidR3 soundfonts) would
 * need their own notice, which public/walzer/audio does not carry, so they stop the
 * build until someone adds it on purpose.
 */
const ALLOWED_LICENSES = new Set(["CC0-1.0", "Unlicense"]);

const argIndex = process.argv.indexOf("--walzer");
const walzerDir = path.resolve(
  argIndex === -1 ? (process.env.WALZER_DIR ?? "") : process.argv[argIndex + 1]
);
if (!walzerDir || walzerDir === root) {
  throw new Error("Pass the Walzer checkout: --walzer <dir> (or WALZER_DIR).");
}

const pin = JSON.parse(
  await readFile(path.join(root, "lib/walzer/pin.json"), "utf-8")
);
const head = execFileSync("git", ["-C", walzerDir, "rev-parse", "HEAD"], {
  encoding: "utf-8",
}).trim();
if (head !== pin.commit) {
  throw new Error(
    `Walzer checkout is at ${head}, the pin is ${pin.commit}. Check out the pin or update lib/walzer/pin.json.`
  );
}

// The checkout's own tsx, never one npx might fetch.
const tsx = path.join(walzerDir, "node_modules/.bin/tsx");
const compile = (songPath) =>
  JSON.parse(
    execFileSync(tsx, [compileScript, walzerDir, songPath], {
      cwd: walzerDir,
      encoding: "utf-8",
      maxBuffer: 64 * 1024 * 1024,
    })
  );

const songFiles = await readdir(songsDir);
/** Sample file name → where it comes from and its licence. */
const sampleFiles = new Map();

const buildSong = (file) => {
  const id = file.replace(/\.music\.js$/u, "");
  const { score, sources, warnings } = compile(path.join(songsDir, file));
  if (warnings.length > 0) {
    throw new Error(`${file}: ${warnings.join("; ")}`);
  }
  const samples = Object.entries(score.assets ?? {}).map(([assetId, asset]) => {
    const source = sources[assetId];
    if (!(source?.bundled && source.url)) {
      throw new Error(`${file}: ${assetId} is not a bundled Walzer sample.`);
    }
    if (!ALLOWED_LICENSES.has(source.license)) {
      throw new Error(`${file}: ${assetId} is licensed ${source.license}.`);
    }
    const name = path.basename(source.url);
    sampleFiles.set(name, source);
    return {
      channels: asset.channels,
      file: `audio/${name}`,
      frames: asset.frames,
      id: assetId,
      license: source.license,
      sampleRate: asset.sampleRate,
    };
  });
  console.log(
    `${score.title}: ${score.tracks.length} tracks, ${score.events.length} events, ${samples.length} samples → public/walzer/songs/${id}.json`
  );
  return {
    bars: score.bars,
    bpm: score.bpm,
    format: "audiocn-walzer-song@1",
    id,
    samples,
    score,
    seconds: score.seconds,
    title: score.title,
    tracks: score.tracks.map((track) => ({
      intensity: track.intensity ?? 0,
      name: track.name,
    })),
    walzer: pin.commit,
  };
};

const songs = songFiles
  .filter((file) => file.endsWith(".music.js"))
  .toSorted()
  .map(buildSong);

// Every song compiled and passed its checks: only now replace what this script
// wrote last time. engine/stems-worklet.js is audiocn's own code and stays.
await Promise.all(
  ["songs", "audio", "engine/music-engine.wasm"].map((generated) =>
    rm(path.join(outDir, generated), { force: true, recursive: true })
  )
);
await Promise.all(
  ["songs", "audio", "engine"].map((dir) =>
    mkdir(path.join(outDir, dir), { recursive: true })
  )
);

const copies = [
  ["public/engine/music-engine.wasm", "engine/music-engine.wasm"],
  ["LICENSE", "LICENSE.txt"],
  ["public/THIRD_PARTY_NOTICES.txt", "THIRD_PARTY_NOTICES.txt"],
  ["public/audio/LICENSE-CC0.txt", "audio/LICENSE-CC0.txt"],
  ["public/audio/LICENSE-Uzu.txt", "audio/LICENSE-Uzu.txt"],
  ...[...sampleFiles].map(([name, source]) => [
    path.join("public", source.url),
    `audio/${name}`,
  ]),
];

const rows = [...sampleFiles]
  .toSorted(([a], [b]) => a.localeCompare(b))
  .map(
    ([name, source]) => `${name}\t${source.license}\tsha256:${source.hash}…`
  );

await Promise.all([
  ...songs.map((song) =>
    writeFile(
      path.join(outDir, "songs", `${song.id}.json`),
      JSON.stringify(song)
    )
  ),
  ...copies.map(([from, to]) =>
    copyFile(path.join(walzerDir, from), path.join(outDir, to))
  ),
  writeFile(
    path.join(outDir, "audio/SOURCES.txt"),
    [
      `Samples copied from Walzer (${pin.repository}) at ${pin.commit}.`,
      "CC0-1.0: see LICENSE-CC0.txt. Unlicense (uzu-drumkit): see LICENSE-Uzu.txt.",
      "Provenance of each file is recorded in Walzer's public/audio/*-SOURCES.json.",
      "",
      ...rows,
      "",
    ].join("\n")
  ),
]);
console.log(`Engine, notices and ${sampleFiles.size} samples → public/walzer/`);
