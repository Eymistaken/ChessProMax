#!/usr/bin/env bash
# Builds ChessProMax-x86_64.AppImage inside a Debian 12 container (glibc 2.36),
# so the result runs on Pardus 23/25, Debian 12+, Ubuntu 22.04+ and newer.
#
#   scripts/build-appimage.sh            # build frontend + AppImage
#
# Requirements on the host: Node 20.19+ (for Vite), podman (or docker).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE="${CONTAINER_ENGINE:-$(command -v podman || command -v docker)}"
IMAGE=chesspromax-builder

cd "$ROOT"
echo "==> Frontend build"
npm run build

if ! "$ENGINE" image exists "$IMAGE" 2>/dev/null && ! "$ENGINE" image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "==> Building container image $IMAGE"
  "$ENGINE" build -t "$IMAGE" -f scripts/container/Containerfile scripts/container
fi

echo "==> Tauri AppImage build (Debian 12)"
"$ENGINE" run --rm \
  -v "$ROOT":/src:Z \
  -v chesspromax-cargo-registry:/opt/cargo/registry \
  -e CARGO_TARGET_DIR=/src/src-tauri/target-debian12 \
  -e APPIMAGE_EXTRACT_AND_RUN=1 \
  -e NO_STRIP=true \
  -w /src \
  "$IMAGE" \
  bash -lc 'npx tauri build --verbose --bundles appimage --config "{\"build\":{\"beforeBuildCommand\":\"\"}}"'

mkdir -p release
SRC="$(ls -t src-tauri/target-debian12/release/bundle/appimage/*.AppImage | head -1)"
cp "$SRC" release/ChessProMax-x86_64.AppImage
chmod +x release/ChessProMax-x86_64.AppImage
echo "==> release/ChessProMax-x86_64.AppImage"
ls -lh release/ChessProMax-x86_64.AppImage
