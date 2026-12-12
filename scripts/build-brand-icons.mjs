import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { createBrandArchive } from "./create-brand-archive.mjs";

const force = process.argv.includes("--force");
const cacheFile = new URL("../.cache/brand-build.sha256", import.meta.url);
const require = createRequire(import.meta.url);
const nextPkgPath = require.resolve("next/package.json");
const nextRequire = createRequire(nextPkgPath);
const sharpPkgPath = path.resolve(
  path.dirname(nextRequire.resolve("sharp")),
  "../package.json"
);

const inputUrls = [
  new URL("../public/brand/logo.svg", import.meta.url),
  new URL("../public/brand/favicon.svg", import.meta.url),
  new URL("../public/brand/wordmark.svg", import.meta.url),
  new URL("build-brand-icons.mjs", import.meta.url),
  new URL("create-brand-archive.mjs", import.meta.url),
];

const outputUrls = [
  new URL("../app/icon.svg", import.meta.url),
  new URL("../app/favicon.ico", import.meta.url),
  new URL("../app/icon.png", import.meta.url),
  new URL("../app/apple-icon.png", import.meta.url),
  new URL("../public/brand/logo-white.svg", import.meta.url),
  new URL("../public/brand/wordmark-white.svg", import.meta.url),
  new URL("../public/brand/logo.png", import.meta.url),
  new URL("../public/brand/logo-white.png", import.meta.url),
  new URL("../public/brand/wordmark.png", import.meta.url),
  new URL("../public/brand/wordmark-white.png", import.meta.url),
  new URL("../public/brand/audiocn-brand-assets.zip", import.meta.url),
  new URL("../lib/brand-assets.json", import.meta.url),
];

const readPackageVersion = async (pkgPath) => {
  const raw = await readFile(pkgPath, "utf-8");
  const { version } = JSON.parse(raw);
  return String(version ?? "");
};

const [inputBytes, nextVersion, sharpVersion] = await Promise.all([
  Promise.all(inputUrls.map((url) => readFile(url))),
  readPackageVersion(nextPkgPath),
  readPackageVersion(sharpPkgPath),
]);

const computeDigest = (outputBytesList) => {
  const hash = createHash("sha256");
  hash.update(`next:${nextVersion}\0sharp:${sharpVersion}\0`);
  for (const bytes of inputBytes) {
    hash.update(bytes);
    hash.update("\0");
  }
  for (const bytes of outputBytesList) {
    hash.update(bytes);
    hash.update("\0");
  }
  return hash.digest("hex");
};

if (!force) {
  try {
    const [rawCached, existingOutputs] = await Promise.all([
      readFile(cacheFile, "utf-8"),
      Promise.all(outputUrls.map((url) => readFile(url))),
    ]);
    if (rawCached.trim() === computeDigest(existingOutputs)) {
      process.exit(0);
    }
  } catch {
    // Missing cache or output file; rebuild below.
  }
}

const sharp = nextRequire("sharp");
const svgDensity = 144;
const [logo, iconBytes, wordmarkBytes] = inputBytes;
const icon = iconBytes.toString("utf-8");
const wordmark = wordmarkBytes.toString("utf-8");

await writeFile(new URL("../app/icon.svg", import.meta.url), icon);
const sizes = [16, 32, 48];
const frames = await Promise.all(
  sizes.map((size) =>
    sharp(Buffer.from(icon), { density: svgDensity })
      .resize(size, size)
      .ensureAlpha()
      .png()
      .toBuffer()
  )
);
const headerSize = 6;
const entrySize = 16;
const header = Buffer.alloc(headerSize + entrySize * frames.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let offset = header.length;

for (const [index, frame] of frames.entries()) {
  const entry = headerSize + entrySize * index;
  header[entry] = sizes[index];
  header[entry + 1] = sizes[index];
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(frame.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += frame.length;
}

await writeFile(
  new URL("../app/favicon.ico", import.meta.url),
  Buffer.concat([header, ...frames])
);
await sharp(Buffer.from(icon), { density: svgDensity })
  .resize(64, 64)
  .png()
  .toFile(new URL("../app/icon.png", import.meta.url).pathname);
await sharp(Buffer.from(icon), { density: svgDensity })
  .resize(180, 180)
  .flatten({ background: "#000000" })
  .png()
  .toFile(new URL("../app/apple-icon.png", import.meta.url).pathname);

const whiteLogo = logo.toString().replace('stroke="#000"', 'stroke="#fff"');
const whiteWordmark = wordmark.replace('fill="#000"', 'fill="#fff"');
const assetExports = [
  { bytes: logo, name: "logo.svg" },
  { bytes: Buffer.from(whiteLogo), name: "logo-white.svg" },
  { bytes: Buffer.from(wordmark), name: "wordmark.svg" },
  { bytes: Buffer.from(whiteWordmark), name: "wordmark-white.svg" },
];
const pngExports = await Promise.all(
  assetExports.map(async ({ name, bytes }) => ({
    bytes: await sharp(bytes, { density: 576 })
      .resize({ width: 1024 })
      .png()
      .toBuffer(),
    name: name.replace(/\.svg$/u, ".png"),
  }))
);
assetExports.push(...pngExports);
await Promise.all(
  assetExports.map(({ name, bytes }) =>
    writeFile(new URL(`../public/brand/${name}`, import.meta.url), bytes)
  )
);
const iconExports = await Promise.all(
  ["icon.svg", "icon.png", "apple-icon.png", "favicon.ico"].map(
    async (name) => ({
      bytes: await readFile(new URL(`../app/${name}`, import.meta.url)),
      name,
    })
  )
);
await writeFile(
  new URL("../public/brand/audiocn-brand-assets.zip", import.meta.url),
  createBrandArchive([...assetExports, ...iconExports])
);
await writeFile(
  new URL("../lib/brand-assets.json", import.meta.url),
  `${JSON.stringify({ logomarkSVG: logo.toString(), logotypeSVG: wordmark }, null, 2)}\n`
);

const writtenOutputs = await Promise.all(
  outputUrls.map((url) => readFile(url))
);
await mkdir(new URL("../.cache", import.meta.url), { recursive: true });
await writeFile(cacheFile, `${computeDigest(writtenOutputs)}\n`);
