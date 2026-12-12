The fonts audiocn.dev uses, bundled so the gallery matches the docs site:
DM Sans (`--font-sans`), Outfit (`--font-heading`), Geist Mono (`--font-mono`) and
Doto (`--font-doto`, the LCD display). All are licensed under the SIL Open Font License 1.1.

Each family's licence, with its copyright notice, is next to the fonts:
`OFL-DMSans.txt`, `OFL-Outfit.txt`, `OFL-GeistMono.txt` and `OFL-Doto.txt`
(from google/fonts). `build.rs` compiles the fonts into the gallery, so
`scripts/build-wasm.sh` copies these files into the web bundle's `licenses/`
folder (also in CI's `gpui-demos` artifact and `public/gpui`).
