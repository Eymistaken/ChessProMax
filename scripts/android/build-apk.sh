#!/usr/bin/env bash
# Builds the signed release APK for phones and tablets (arm64-v8a and
# armeabi-v7a in one file; x86_64 only on request, see ANDROID_TARGETS):
#
#   scripts/android/build-apk.sh   ->   release/ChessProMax-<version>-android.apk
#
# Works locally and in GitHub Actions (ubuntu-latest). Requirements:
#   - Node 20.19+ and `npm ci` already run
#   - Rust with targets aarch64-linux-android, armv7-linux-androideabi, x86_64-linux-android
#   - JDK 17 or 21 (JAVA_HOME); Gradle 9 / AGP 9 do not run on every newer JDK
#   - Android SDK (ANDROID_HOME) with accepted licenses; Gradle downloads the
#     platform and build-tools it needs. An NDK (NDK_HOME, r27 or newer).
#
# Environment (all optional locally, defaults in brackets):
#   ANDROID_HOME   Android SDK                 [$ANDROID_SDK_ROOT or ~/Android/Sdk]
#   NDK_HOME       Android NDK                 [newest $ANDROID_HOME/ndk/*]
#   JAVA_HOME      JDK used by Gradle          [~/.local/jdk-21 when it exists]
#   Release signing, one of:
#     ANDROID_KEYSTORE_PATH + ANDROID_KEYSTORE_PASSWORD + ANDROID_KEY_ALIAS + ANDROID_KEY_PASSWORD
#     ANDROID_KEYSTORE_PROPERTIES  path to a keystore.properties file
#                                  [~/.config/chesspromax-android/keystore.properties,
#                                   then keys/android/keystore.properties in the project]
#   ANDROID_CERT_SHA256  expected signing certificate SHA-256; the build fails
#                      when the APK is signed with any other key
#   ALLOW_UNSIGNED=1   build without a key (the APK is unsigned and cannot be installed)
#   ANDROID_TARGETS    Rust targets to include ["aarch64 armv7"]; add x86_64 for
#                      emulators. Every target embeds the whole game (~40 MB).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

die() { echo "error: $*" >&2; exit 1; }

VERSION="$(node -p "require('./package.json').version")"
OUT="release/ChessProMax-${VERSION}-android.apk"

# --- Toolchain -------------------------------------------------------------
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
[ -d "$ANDROID_HOME" ] || die "Android SDK not found at $ANDROID_HOME (set ANDROID_HOME)"
if [ -z "${NDK_HOME:-}" ]; then
  NDK_HOME="$(find "$ANDROID_HOME/ndk" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -1)"
fi
[ -n "$NDK_HOME" ] && [ -d "$NDK_HOME" ] || die "Android NDK not found (set NDK_HOME or install ndk;27.x with sdkmanager)"
export NDK_HOME
if [ -z "${JAVA_HOME:-}" ] && [ -x "$HOME/.local/jdk-21/bin/java" ]; then
  export JAVA_HOME="$HOME/.local/jdk-21"
fi
if [ -n "${JAVA_HOME:-}" ]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi
command -v java >/dev/null || die "no JDK found (set JAVA_HOME to a JDK 17 or 21)"

BUILD_TOOLS="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -1)"

echo "==> ChessProMax ${VERSION} for Android"
echo "    ANDROID_HOME=$ANDROID_HOME"
echo "    NDK_HOME=$NDK_HOME"
echo "    java: $(java -version 2>&1 | head -1)"

[ -f src-tauri/gen/android/app/build.gradle.kts ] \
  || die "src-tauri/gen/android is missing; it is part of the repository (do not regenerate it with 'tauri android init')"

# --- Signing (only checks presence; never prints secrets) -------------------
if [ -n "${ANDROID_KEYSTORE_PATH:-}" ]; then
  [ -f "$ANDROID_KEYSTORE_PATH" ] || die "ANDROID_KEYSTORE_PATH does not point to a file"
  for v in ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
    [ -n "${!v:-}" ] || die "$v is not set"
  done
  echo "    signing: keystore from ANDROID_KEYSTORE_PATH"
else
  PROPS="${ANDROID_KEYSTORE_PROPERTIES:-$HOME/.config/chesspromax-android/keystore.properties}"
  if [ -z "${ANDROID_KEYSTORE_PROPERTIES:-}" ] && [ ! -f "$PROPS" ] && [ -f "$ROOT/keys/android/keystore.properties" ]; then
    PROPS="$ROOT/keys/android/keystore.properties"
  fi
  if [ -f "$PROPS" ]; then
    echo "    signing: $PROPS"
  elif [ "${ALLOW_UNSIGNED:-}" = 1 ]; then
    echo "    signing: none (ALLOW_UNSIGNED=1)"
  else
    die "no release key: set ANDROID_KEYSTORE_PATH/_PASSWORD, ANDROID_KEY_ALIAS/_PASSWORD or provide $PROPS"
  fi
fi

# --- Build -----------------------------------------------------------------
echo "==> Frontend build"
npm run build

TARGETS="${ANDROID_TARGETS:-aarch64 armv7}"
echo "==> Tauri Android build ($TARGETS)"
# shellcheck disable=SC2086
npx tauri android build --ci --apk --target $TARGETS \
  --config '{"build":{"beforeBuildCommand":""}}'

APK_DIR=src-tauri/gen/android/app/build/outputs/apk/universal/release
APK="$APK_DIR/app-universal-release.apk"
if [ ! -f "$APK" ]; then
  APK="$APK_DIR/app-universal-release-unsigned.apk"
  [ -f "$APK" ] || die "no APK found in $APK_DIR"
fi

mkdir -p release
cp "$APK" "$OUT"
echo "==> $OUT ($(du -h "$OUT" | cut -f1))"

# Verify the signature. apksigner's exit status decides; its output format
# differs between build-tools versions, so it is only shown, not parsed,
# except for the optional certificate check below.
if [ -n "$BUILD_TOOLS" ] && [ -x "$BUILD_TOOLS/apksigner" ]; then
  echo "==> apksigner from $(basename "$BUILD_TOOLS")"
  if VERIFY="$("$BUILD_TOOLS/apksigner" verify --verbose --print-certs "$OUT" 2>&1)"; then
    echo "$VERIFY" | grep -iE "verified using|certificate (SHA-256|DN)" || true
    if [ -n "${ANDROID_CERT_SHA256:-}" ]; then
      want="$(echo "$ANDROID_CERT_SHA256" | tr -d ': ' | tr 'A-F' 'a-f')"
      echo "$VERIFY" | tr -d ': ' | tr 'A-F' 'a-f' | grep -q "$want" \
        || die "APK is signed, but not with the expected key (ANDROID_CERT_SHA256)"
      echo "==> Signed with the expected key"
    fi
    echo "==> Signature verified"
  elif [ "${ALLOW_UNSIGNED:-}" = 1 ]; then
    echo "==> APK is unsigned (ALLOW_UNSIGNED=1)"
  else
    echo "$VERIFY" >&2
    die "apksigner could not verify $OUT"
  fi
else
  echo "==> apksigner not found; signature not checked"
fi
