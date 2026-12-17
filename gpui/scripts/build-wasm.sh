#!/usr/bin/env bash
# Builds the gallery to wasm and writes the browser bundle (default: target/web/).
#   scripts/build-wasm.sh [outdir]
# Then open <outdir>/index.html?demo=<slug>&variant=<name>&theme=light|dark over HTTP
# (e.g. `python3 -m http.server -d target/web`), or use scripts/web-shot.sh.
# Needs the toolchain from rust-toolchain.toml (rustup installs it, wasm target included).
# Uses wasm-bindgen from PATH when it is the pinned version, else installs the pinned,
# checksum-verified release with scripts/install-wasm-bindgen.sh.
# Optional: wasm-opt (binaryen) shrinks the bundle when it's on PATH (skip with NO_WASM_OPT=1).
set -euo pipefail
# A relative [outdir] is relative to where this is run from; the default is gpui/target/web.
OUT="${1:-}"
case "$OUT" in "" | /*) ;; *) OUT="$PWD/$OUT" ;; esac
cd "$(dirname "$0")/.."
OUT="${OUT:-$PWD/target/web}"
WASM_BINDGEN_VERSION=0.2.129

cargo build --locked --release --target wasm32-unknown-unknown -p audiocn-gallery
TARGET_DIR="$(cargo metadata --format-version 1 --no-deps | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')"

if ! wasm-bindgen --version 2>/dev/null | grep -qx "wasm-bindgen $WASM_BINDGEN_VERSION"; then
  PATH="$(bash scripts/install-wasm-bindgen.sh):$PATH"
fi

mkdir -p "$OUT"
wasm-bindgen --target web --no-typescript --out-dir "$OUT" --out-name gallery \
  "$TARGET_DIR/wasm32-unknown-unknown/release/gallery.wasm"
if [ -z "${NO_WASM_OPT:-}" ] && wasm-opt --version >/dev/null 2>&1; then
  wasm-opt -Os --enable-bulk-memory --enable-nontrapping-float-to-int --enable-reference-types \
    "$OUT/gallery_bg.wasm" -o "$OUT/gallery_bg.wasm"
fi
# Versions gallery.js and its wasm together (index.html loads them with ?v=<hash>).
BUILD_ID="$(cat "$OUT/gallery.js" "$OUT/gallery_bg.wasm" | sha256sum | cut -c1-12)"
sed "s/__BUILD__/$BUILD_ID/g" crates/gallery/index.html >"$OUT/index.html"
# The wasm embeds the gallery's OFL fonts: their notices and licences ship with it.
mkdir -p "$OUT/licenses"
cp crates/gallery/assets/fonts/OFL-*.txt "$OUT/licenses/"
ls -lh "$OUT"
