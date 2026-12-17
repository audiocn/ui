#!/usr/bin/env bash
# Builds the live GPUI examples for the docs (/docs/gpui) locally: the gallery crate
# in gpui/, compiled to WebAssembly, written to public/gpui.
#
#   pnpm gpui:build
#   NEXT_PUBLIC_GPUI_DEMO_ROOT=/gpui pnpm dev     # then view them
#
# Opt-in: `pnpm build` never compiles Rust. CI builds the same bundle
# (.github/workflows/gpui.yml, artifact "gpui-demos") and publishes main's to
# GitHub Pages; a deployment loads it from wherever NEXT_PUBLIC_GPUI_DEMO_ROOT
# points (Vercel: GitHub Pages by default, lib/docs/gpui-demo-root.ts). Without a
# demo root the GPUI pages still build; their previews say the live demo isn't
# available.
#
# Needs rustup (the pinned toolchain in gpui/rust-toolchain.toml installs itself,
# wasm target included). wasm-bindgen is installed pinned and checksum-verified
# into gpui/target/tools if it isn't on PATH.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v cargo >/dev/null 2>&1; then
  echo "gpui:build needs Rust (https://rustup.rs). The site builds without it." >&2
  exit 1
fi

bash "$ROOT/gpui/scripts/build-wasm.sh" "$ROOT/public/gpui"
echo "Built public/gpui. View it with: NEXT_PUBLIC_GPUI_DEMO_ROOT=/gpui pnpm dev"
