#!/usr/bin/env sh
# Build script for Vercel (Amazon Linux 2023 / Linux x86_64).
# Ensures Clang 16+, wasm-ld, Blood 0.0.25, and Tailwind CSS v4 standalone CLI are available,
# then builds the static site + WASM islands into `dist/`.
set -eu

BLOOD_VERSION="${BLOOD_VERSION:-0.0.25}"
TAILWIND_VERSION="${TAILWIND_VERSION:-4.3.5}"

export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
mkdir -p "$HOME/.local/bin"

run_pkg_install() {
  if [ "$(id -u)" = "0" ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo -n "$@"
  else
    return 1
  fi
}

clang_major() {
  "$1" --version 2>/dev/null | sed -n 's/.*version \([0-9][0-9]*\).*/\1/p' | head -n 1
}

find_clang16() {
  for cand in clang-21 clang-20 clang-19 clang-18 clang-17 clang-16 clang; do
    if p="$(command -v "$cand" 2>/dev/null)"; then
      maj="$(clang_major "$p")"
      if [ -n "$maj" ] && [ "$maj" -ge 16 ] 2>/dev/null; then
        printf '%s\n' "$p"
        return 0
      fi
    fi
  done
  return 1
}

find_wasm_ld() {
  for cand in wasm-ld-21 wasm-ld-20 wasm-ld-19 wasm-ld-18 wasm-ld-17 wasm-ld-16 wasm-ld; do
    if p="$(command -v "$cand" 2>/dev/null)"; then
      printf '%s\n' "$p"
      return 0
    fi
  done
  # LLVM's `lld` dispatches on argv[0], so symlinking `wasm-ld -> lld-*` works cleanly.
  for cand in lld-21 lld-20 lld-19 lld-18 lld-17 lld-16 lld; do
    if p="$(command -v "$cand" 2>/dev/null)"; then
      printf '%s\n' "$p"
      return 0
    fi
  done
  return 1
}

if ! find_clang16 >/dev/null 2>&1 || ! find_wasm_ld >/dev/null 2>&1; then
  echo "==> Installing Clang 16+ and LLD"
  if command -v dnf >/dev/null 2>&1; then
    # Amazon Linux 2023 ships Clang 15 as `clang`, and Clang 18/19 as versioned packages.
    run_pkg_install dnf install -y clang19 lld19 \
      || run_pkg_install dnf install -y clang18 lld18 \
      || run_pkg_install dnf install -y clang17 lld17 \
      || run_pkg_install dnf install -y clang16 lld16 \
      || run_pkg_install dnf install -y clang lld
  elif command -v apt-get >/dev/null 2>&1; then
    run_pkg_install apt-get update && run_pkg_install apt-get install -y --no-install-recommends clang lld
  else
    echo "error: Clang 16+ and wasm-ld are required but no supported package manager was found" >&2
    exit 1
  fi
fi

CLANG_BIN="$(find_clang16)" || {
  echo "error: could not locate Clang 16+ on PATH" >&2
  exit 1
}
WASM_LD_BIN="$(find_wasm_ld)" || {
  echo "error: could not locate wasm-ld/lld on PATH" >&2
  exit 1
}

export BLOOD_CC="$CLANG_BIN"
if [ "$CLANG_BIN" != "$HOME/.local/bin/clang" ]; then
  ln -sf "$CLANG_BIN" "$HOME/.local/bin/clang"
fi
if [ "$WASM_LD_BIN" != "$HOME/.local/bin/wasm-ld" ]; then
  ln -sf "$WASM_LD_BIN" "$HOME/.local/bin/wasm-ld"
fi

echo "==> Using Clang: $("$CLANG_BIN" --version | head -n 1)"
echo "==> Using wasm-ld: $("$HOME/.local/bin/wasm-ld" --version | head -n 1)"

if ! command -v blood >/dev/null 2>&1; then
  echo "==> Installing Blood ${BLOOD_VERSION}"
  curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh -o /tmp/install_blood.sh
  sh /tmp/install_blood.sh --version "$BLOOD_VERSION"
  rm -f /tmp/install_blood.sh
fi

if ! command -v tailwindcss >/dev/null 2>&1; then
  echo "==> Installing Tailwind CSS v${TAILWIND_VERSION} standalone CLI"
  ARCH="$(uname -m)"
  case "$ARCH" in
    aarch64|arm64) TW_ARCH="arm64" ;;
    *) TW_ARCH="x64" ;;
  esac
  curl -fsSL "https://github.com/tailwindlabs/tailwindcss/releases/download/v${TAILWIND_VERSION}/tailwindcss-linux-${TW_ARCH}" \
    -o "$HOME/.local/bin/tailwindcss"
  chmod +x "$HOME/.local/bin/tailwindcss"
fi

chmod +x scripts/build.sh
./scripts/build.sh dist
