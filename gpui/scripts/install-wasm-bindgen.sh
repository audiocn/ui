#!/usr/bin/env bash
# Installs the pinned wasm-bindgen CLI into <dir>/bin (default: gpui/target/tools),
# verifying the release tarball's SHA-256, and prints the bin directory (absolute).
# A relative <dir> is relative to where this is run from.
#
#   scripts/install-wasm-bindgen.sh [dir]
#
# The version must match the `wasm-bindgen` dependency in crates/gallery/Cargo.toml.
# Checksums are GitHub's asset digests for the release
# (gh api repos/wasm-bindgen/wasm-bindgen/releases/tags/<version>).
set -euo pipefail
VERSION=0.2.129
DIR="${1:-}"
case "$DIR" in "" | /*) ;; *) DIR="$PWD/$DIR" ;; esac
cd "$(dirname "$0")/.."
DIR="${DIR:-$PWD/target/tools}"
BIN="$DIR/bin"

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) TARGET=x86_64-unknown-linux-musl SHA256=82d12bb940e2d4e72e0d5605387fc1b8ca179044e012b620f0ce4e7440e8320e ;;
  Linux-aarch64) TARGET=aarch64-unknown-linux-musl SHA256=2ed4351c35dd9440308bbb02767d47ea278efe851a52465300f3c94f5b6c2a87 ;;
  Darwin-arm64) TARGET=aarch64-apple-darwin SHA256=81d4a23d56b3c3eb8187658329116d50e0b228a93b343825fb71f70179051cd1 ;;
  Darwin-x86_64) TARGET=x86_64-apple-darwin SHA256=7e028879a68ec53dae14048b55cc5215f6df75b17a9c1426fac8fa086d3202fd ;;
  *) echo "install-wasm-bindgen: no pinned build for $(uname -s)-$(uname -m); run: cargo install wasm-bindgen-cli --version $VERSION --locked" >&2; exit 1 ;;
esac

if "$BIN/wasm-bindgen" --version 2>/dev/null | grep -qx "wasm-bindgen $VERSION"; then
  echo "$BIN"
  exit 0
fi

NAME="wasm-bindgen-$VERSION-$TARGET"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl --proto '=https' --tlsv1.2 -sSfL -o "$TMP/$NAME.tar.gz" \
  "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/$VERSION/$NAME.tar.gz"
if command -v sha256sum >/dev/null 2>&1; then
  echo "$SHA256  $TMP/$NAME.tar.gz" | sha256sum -c - >&2
else
  echo "$SHA256  $TMP/$NAME.tar.gz" | shasum -a 256 -c - >&2
fi
tar -xzf "$TMP/$NAME.tar.gz" -C "$TMP"
mkdir -p "$BIN"
install -m 0755 "$TMP/$NAME/wasm-bindgen" "$BIN/wasm-bindgen"
echo "$BIN"
