#!/usr/bin/env sh
# Build script for Vercel (Amazon Linux 2023 / Linux x86_64).
# Installs Clang/LLD, Blood 0.0.25, and Tailwind CSS v4 standalone CLI if absent,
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

if ! command -v clang >/dev/null 2>&1 || ! command -v wasm-ld >/dev/null 2>&1; then
  echo "==> Installing clang and lld"
  if command -v dnf >/dev/null 2>&1; then
    run_pkg_install dnf install -y clang lld
  elif command -v yum >/dev/null 2>&1; then
    run_pkg_install yum install -y clang lld
  elif command -v apt-get >/dev/null 2>&1; then
    run_pkg_install apt-get update && run_pkg_install apt-get install -y --no-install-recommends clang lld
  else
    echo "error: clang and wasm-ld are required but no supported package manager was found" >&2
    exit 1
  fi
fi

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
