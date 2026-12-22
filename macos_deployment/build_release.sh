#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/macos_deployment/dist"

mkdir -p "$DIST_DIR"

npm --prefix "$ROOT_DIR/frontend" ci
npm --prefix "$ROOT_DIR/frontend" run tauri:build

DMG_PATH="$(find "$ROOT_DIR/backend/target/aarch64-apple-darwin/release/bundle/dmg" -name '*.dmg' | head -n 1)"
cp "$DMG_PATH" "$DIST_DIR/"
shasum -a 256 "$DIST_DIR/$(basename "$DMG_PATH")"
