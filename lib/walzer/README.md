# Walzer in audiocn

The mix set plays songs with [Walzer](https://github.com/DominikScholz/walzer)'s Rust/WASM engine. This folder is the thin part of Walzer that audiocn keeps, plus the host that runs it.

## The pin

Everything here and in `public/walzer/` comes from one Walzer commit, recorded in [`pin.json`](./pin.json):

- Repository: https://github.com/DominikScholz/walzer
- Commit: `45fb9de26cd9ab716c5fda67b9acb0ff6dddb4ea` (main, 2026-12-10)

We do not use the npm package `walzerjs`: 0.2.0 predates a breaking change to the score format on main, ships an older engine, and its `new URL("../public/", import.meta.url)` fails Next 16's Turbopack build.

## What is vendored, and from where

| audiocn file | From Walzer | Changed |
| --- | --- | --- |
| `lib/walzer/score.ts` | `src/score/types.ts` | Only the fields the mix set reads |
| `lib/walzer/stems.ts` | `waveformStem` in `src/backends/waveform.ts` | Playback stems: silent placeholders keep every note's index, so each stem is sample-exact |
| `public/walzer/engine/stems-worklet.js` | `public/engine/worklet.js` | One engine per stem, one output per stem, layout timing; no live edits or seek tails yet |
| `public/walzer/engine/music-engine.wasm` | `public/engine/music-engine.wasm` | Unchanged |
| `public/walzer/songs/kanal-fable.json` | compiled from `examples/kanal-fable.music.js` | Built by `scripts/build-walzer-songs.mjs` |
| `public/walzer/audio/*.flac` | `public/audio/` | Unchanged, only the 16 files Kanal (Fable) uses |
| `scripts/walzer/songs/kanal-fable.music.js` | `examples/kanal-fable.music.js` | Unchanged |

`engine-host.ts` and `song.ts` are audiocn's own.

The Walzer compiler runs only in `scripts/build-walzer-songs.mjs`, against a Walzer checkout at the pin. Its output is committed. No Walzer compiler code reaches the browser, and nothing runs `eval` or `new Function`.

## Licences

- **Walzer** code, engine, worklet and example songs (the Kanal composition included): MIT, Copyright (c) 2026 Dominik Scholz. The text is in [`public/walzer/LICENSE.txt`](../../public/walzer/LICENSE.txt) and in the repository's `THIRD_PARTY_NOTICES.md`.
- **Inside `music-engine.wasm`**: a port of ZzFX (MIT, Copyright (c) 2019 Frank Force) and permissive Rust crates (fundsp, fft-convolver, serde and others, MIT or Apache-2.0). Their notices are in [`public/walzer/THIRD_PARTY_NOTICES.txt`](../../public/walzer/THIRD_PARTY_NOTICES.txt), Walzer's own notices file for its web build, shipped beside the engine.
- **Kanal (Fable)'s samples**: 4 are CC0-1.0 (Sonic Pi drums, the VCSL tubular bell) and 12 are Unlicense (uzu-drumkit). The list is in [`public/walzer/audio/SOURCES.txt`](../../public/walzer/audio/SOURCES.txt), with `LICENSE-CC0.txt` and `LICENSE-Uzu.txt` beside it. The build script refuses any sample under another licence.

The mix set shows a visible credit with links to these files.

## Changing the pin or adding a song

1. Check out Walzer at the new commit and run `npm ci` in it.
2. Update `pin.json`, and add or replace songs in `scripts/walzer/songs/`.
3. Run `node scripts/build-walzer-songs.mjs --walzer <checkout>`.
4. Diff `stems-worklet.js` against Walzer's `public/engine/worklet.js` and the engine's exports (`src/backends/wasm-runtime.ts`), since the worklet calls the engine directly.
