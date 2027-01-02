# JD Portfolio

A personal portfolio refactored 1-to-1 into the **[Blood](https://github.com/anomalyco/blood)** programming language using **[blood-web](https://github.com/anomalyco/blood-web)** (SSG + resumable WebAssembly islands) and **Tailwind CSS v4** (standalone CLI, zero Node/npm/Vite required).

## Architecture

- **`site/` (`portfolio_site`)** — Static Site Generator in Blood: pre-renders the full HTML document (SEO metadata, Open Graph, Twitter Card, JSON-LD `@graph`, Google Fonts, and all static sections: `Hero`, `About`, `Experience`, `FeaturedProjects`, `Footer`) with content-hashed assets.
- **`app/` (`portfolio_app`)** — Freestanding, zero-import `wasm32-unknown-unknown` shared module hosting the two interactive islands that hydrate in place over server HTML:
  - `header`: sticky scroll state, system/dark/light theme manager (`localStorage` + `prefers-color-scheme`), and mobile fullscreen overlay menu with body scroll lock.
  - `hero-contact`: "Get in touch" dropdown with click-outside dismissal and `Escape` key handling.
- **`styles/input.css`** — Vintage parchment/espresso design system compiled by Tailwind CSS v4 standalone CLI.
- **`vendor/blood-web/`** — Pinned `pkg/web`, `pkg/web_build`, and `js/blood-dom.min.js` runtime from `anomalyco/blood-web`.

## Prerequisites

- **Blood `0.0.25`** (`curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh`)
- **Clang 16+ & LLD (`wasm-ld`)** (`sudo apt install clang lld`)
- **Tailwind CSS v4 standalone CLI** (`tailwindcss` on `PATH`)

## Local Development & Verification

```sh
# Typecheck, lint, and run Blood unit tests
blood check --all-errors app/ site/
blood lint app/ site/
blood test app/app_tests.blood site/site_tests.blood --engine native

# Full build (CSS + portfolio.wasm + SSG -> dist/)
./scripts/build.sh dist

# Build and preview locally (default port 4173)
./scripts/dev.sh 4173
```

## Docker Deployment

```sh
GA_ID=G-XXXXXXX docker-compose up --build
```

Production builds compile everything in a multi-stage Dockerfile and serve the generated static files from `nginx:stable-alpine` behind Traefik.

## Environment Variables

- `GA_ID` (or `VITE_GA_ID` for backwards compatibility) — Optional Google Analytics 4 Measurement ID embedded at build time.
- `BUILD_YEAR` — Set to pin the copyright year. By default, the HTML includes the build year and the browser updates it to the visitor’s current year on page load, without a rebuild.

## License

This project is private and proprietary. Vendored `blood-web` files under `vendor/blood-web/` remain MIT licensed.
