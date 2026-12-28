#!/usr/bin/env sh
set -eu

OUT_DIR="${1:-dist}"
BLOOD_BIN="${BLOOD_BIN:-blood}"
TAILWIND_BIN="${TAILWIND_BIN:-tailwindcss}"

mkdir -p target

echo "==> Building Tailwind CSS (styles/input.css -> target/styles.css)"
"$TAILWIND_BIN" -i styles/input.css -o target/styles.css --minify

echo "==> Building WASM islands (portfolio_app.root -> target/portfolio.wasm)"
"$BLOOD_BIN" build portfolio_app.root \
  -o target/portfolio.wasm \
  --emit cdylib \
  --target wasm32-unknown-unknown \
  --opt z

echo "==> Building static site generator (portfolio_site.main -> target/portfolio-build)"
"$BLOOD_BIN" build portfolio_site.main -o target/portfolio-build

echo "==> Generating static site -> $OUT_DIR"
BUILD_YEAR="${BUILD_YEAR:-$(date +%Y)}" ./target/portfolio-build "$OUT_DIR"
