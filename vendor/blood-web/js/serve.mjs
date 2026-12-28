// Tiny zero-dependency static preview server for `web_build` output directories.
// Usage: bun js/serve.mjs [dir] [port] [--dev] [--isolated]
import { realpathSync, statSync, watch } from "node:fs";
import { extname, join, resolve, sep } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const DEV_EVENTS_PATH = "/__bw_dev/events";
const DEV_SCRIPT = `<script>(()=>{const es=new EventSource("${DEV_EVENTS_PATH}");es.addEventListener("css",e=>{const rel="/"+String(e.data||"").replace(/^\\/+/, "");const t=String(Date.now());for(const el of document.querySelectorAll('link[rel~="stylesheet"][href]')){const u=new URL(el.getAttribute("href"),location.href);if(u.origin===location.origin&&u.pathname===rel){u.searchParams.set("t",t);el.setAttribute("href",u.pathname+u.search+u.hash);}}});es.addEventListener("reload",()=>location.reload());})();</script>`;
const encoder = new TextEncoder();

const DOS_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])$/i;
const BAD_SEG_CHAR_RE = /[\x00-\x1f\x7f\\/:*?"<>|]/;
const ENCODED_FORBIDDEN_RE = /%(?:5c|2f|00)/i;
const UNC_OR_NT_RE = /^(?:[/\\]{2}|[/\\]\?\?(?:[/\\]|$))/;

export function isDosDeviceName(segment) {
  const cut = segment.search(/[.:]/);
  const stem = (cut === -1 ? segment : segment.slice(0, cut)).replace(/[ .]+$/, "");
  return DOS_DEVICE_RE.test(stem);
}

function isWithinRoot(candidate, rootDir) {
  const a = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  const b = process.platform === "win32" ? rootDir.toLowerCase() : rootDir;
  if (a === b) return true;
  const prefix = b.endsWith(sep) ? b : b + sep;
  return a.startsWith(prefix);
}

function extractRawPath(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0) return null;
  let target = rawUrl;
  const scheme = rawUrl.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#\\]*/i);
  if (scheme) {
    target = rawUrl.slice(scheme[0].length);
    if (target === "") return "/";
  }
  // Check UNC/NT-namespace prefixes before stripping a query string so `/??/` is caught.
  if (UNC_OR_NT_RE.test(target)) return target;
  const q = target.search(/[?#]/);
  return q === -1 ? target : target.slice(0, q);
}

/**
 * Validates a request URL or raw pathname and resolves it strictly inside `rootDir`.
 * Returns `{ status: 200, path }` on success, or `{ status: 400 | 403, path: null }`.
 */
export function resolveSafePath(rootDir, rawUrl) {
  const rawPath = extractRawPath(rawUrl);
  if (!rawPath || !rawPath.startsWith("/")) return { status: 403, path: null };
  if (UNC_OR_NT_RE.test(rawPath)) return { status: 403, path: null };
  if (rawPath.includes("\\") || rawPath.includes("\0") || ENCODED_FORBIDDEN_RE.test(rawPath)) {
    return { status: 403, path: null };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { status: 400, path: null };
  }

  if (!decoded.startsWith("/") || UNC_OR_NT_RE.test(decoded)) {
    return { status: 403, path: null };
  }
  if (decoded.includes("\\") || decoded.includes("\0") || decoded.includes(":")) {
    return { status: 403, path: null };
  }

  const trimmed = decoded.length > 1 && decoded.endsWith("/") ? decoded.slice(1, -1) : decoded.slice(1);
  const absRoot = resolve(rootDir);
  if (trimmed === "") {
    return { status: 200, path: absRoot };
  }

  const segments = trimmed.split("/");
  for (const seg of segments) {
    if (seg === "" || seg === "." || seg === "..") return { status: 403, path: null };
    if (BAD_SEG_CHAR_RE.test(seg)) return { status: 403, path: null };
    if (seg.endsWith(".") || seg.endsWith(" ")) return { status: 403, path: null };
    if (isDosDeviceName(seg)) return { status: 403, path: null };
  }

  const candidate = resolve(absRoot, ...segments);
  if (!isWithinRoot(candidate, absRoot)) return { status: 403, path: null };
  return { status: 200, path: candidate };
}

function tryRealFile(candidate, realRoot) {
  let real;
  let st;
  try {
    real = realpathSync(candidate);
    if (!isWithinRoot(real, realRoot)) return { kind: "forbidden" };
    st = statSync(real);
  } catch (err) {
    const code = err && err.code;
    if (code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
    if (code === "EACCES" || code === "EPERM" || code === "EINVAL") return { kind: "forbidden" };
    return { kind: "missing" };
  }
  if (st.isDirectory()) return { kind: "dir", path: real };
  if (st.isFile()) return { kind: "file", path: real };
  return { kind: "forbidden" };
}

function injectDevScript(html) {
  const idx = html.toLowerCase().lastIndexOf("</body>");
  return idx === -1 ? html + DEV_SCRIPT : html.slice(0, idx) + DEV_SCRIPT + html.slice(idx);
}

async function notFoundResponse(realRoot, extraHeaders, dev) {
  const nf = tryRealFile(join(realRoot, "404.html"), realRoot);
  if (nf.kind === "file") {
    const body = dev ? injectDevScript(await Bun.file(nf.path).text()) : Bun.file(nf.path);
    return new Response(body, {
      status: 404,
      headers: {
        "Content-Type": MIME[".html"],
        "X-Content-Type-Options": "nosniff",
        ...extraHeaders,
      },
    });
  }
  return new Response("not found", {
    status: 404,
    headers: { "X-Content-Type-Options": "nosniff", ...extraHeaders },
  });
}

function createDevHub(realRoot) {
  const clients = new Set();
  const pendingCss = new Set();
  let pendingReload = false;
  let timer = null;

  const broadcast = (event, data) => {
    const chunk = encoder.encode(`event: ${event}\ndata: ${data}\n\n`);
    for (const ctrl of clients) {
      try {
        ctrl.enqueue(chunk);
      } catch {
        clients.delete(ctrl);
      }
    }
  };

  const flush = () => {
    timer = null;
    if (pendingReload) {
      pendingReload = false;
      pendingCss.clear();
      broadcast("reload", "reload");
      return;
    }
    for (const rel of pendingCss) broadcast("css", rel);
    pendingCss.clear();
  };

  const watcher = watch(realRoot, { recursive: true }, (_event, filename) => {
    const rel = typeof filename === "string" ? filename.replaceAll("\\", "/").replace(/^(?:\.\/|\/)+/, "") : "";
    if (rel && extname(rel).toLowerCase() === ".css") {
      pendingCss.add(rel);
    } else {
      pendingReload = true;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 80);
  });

  return {
    subscribe(req, extraHeaders) {
      let ctrl;
      const cleanup = () => {
        if (!ctrl) return;
        clients.delete(ctrl);
        try { ctrl.close(); } catch {}
        ctrl = null;
      };
      const stream = new ReadableStream({
        start(c) {
          ctrl = c;
          clients.add(c);
          c.enqueue(encoder.encode(": connected\n\n"));
          req.signal?.addEventListener("abort", cleanup, { once: true });
        },
        cancel: cleanup,
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Connection": "keep-alive",
          "X-Content-Type-Options": "nosniff",
          ...extraHeaders,
        },
      });
    },
    close() {
      if (timer) { clearTimeout(timer); timer = null; }
      watcher.close();
      for (const ctrl of clients) {
        try { ctrl.close(); } catch {}
      }
      clients.clear();
    },
  };
}

export function startServer(dir = "target/landing-dist", port = 4173, opts = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`invalid port: ${port}`);
  }
  const realRoot = realpathSync(resolve(dir));
  if (!statSync(realRoot).isDirectory()) {
    throw new Error(`not a directory: ${dir}`);
  }

  const dev = Boolean(opts.dev);
  const isolated = Boolean(opts.isolated);
  const extraHeaders = {};
  if (dev) extraHeaders["Cache-Control"] = "no-store";
  if (isolated) {
    extraHeaders["Cross-Origin-Opener-Policy"] = "same-origin";
    extraHeaders["Cross-Origin-Embedder-Policy"] = "require-corp";
  }
  const hasExtra = dev || isolated;
  const hub = dev ? createDevHub(realRoot) : null;

  const serveOpts = {
    port,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (hub && req.method === "GET" && extractRawPath(req.url) === DEV_EVENTS_PATH) {
        return hub.subscribe(req, extraHeaders);
      }

      const checked = resolveSafePath(realRoot, req.url);
      if (checked.status === 400) {
        return new Response("bad request", hasExtra ? { status: 400, headers: extraHeaders } : { status: 400 });
      }
      if (checked.status !== 200 || !checked.path) {
        return new Response("forbidden", hasExtra ? { status: 403, headers: extraHeaders } : { status: 403 });
      }

      let hit = tryRealFile(checked.path, realRoot);
      if (hit.kind === "dir") {
        hit = tryRealFile(join(hit.path, "index.html"), realRoot);
      }
      if (hit.kind === "forbidden") {
        return new Response("forbidden", hasExtra ? { status: 403, headers: extraHeaders } : { status: 403 });
      }
      if (hit.kind !== "file") return notFoundResponse(realRoot, extraHeaders, dev);

      const ct = MIME[extname(hit.path).toLowerCase()] || "application/octet-stream";
      const body = dev && ct.startsWith("text/html")
        ? injectDevScript(await Bun.file(hit.path).text())
        : Bun.file(hit.path);
      return new Response(body, {
        headers: {
          "Content-Type": ct,
          "X-Content-Type-Options": "nosniff",
          ...extraHeaders,
        },
      });
    },
  };
  if (dev) serveOpts.idleTimeout = 0;

  let server;
  try {
    server = Bun.serve(serveOpts);
  } catch (err) {
    hub?.close();
    throw err;
  }

  if (hub) {
    const origStop = server.stop.bind(server);
    server.stop = (closeActive) => {
      hub.close();
      return origStop(closeActive);
    };
  }
  return server;
}

if (import.meta.main) {
  let dev = false;
  let isolated = false;
  const positional = [];
  for (const arg of process.argv.slice(2)) {
    if (arg === "--dev") dev = true;
    else if (arg === "--isolated") isolated = true;
    else positional.push(arg);
  }
  const dir = positional[0] || "target/landing-dist";
  const port = positional[1] !== undefined ? Number(positional[1]) : 4173;
  const server = startServer(dir, port, { dev, isolated });
  if (dev) {
    const shutdown = () => {
      server.stop(true);
      process.exit(0);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  }
  const flags = [dev && "dev", isolated && "isolated"].filter(Boolean);
  const suffix = flags.length ? ` (${flags.join(", ")})` : "";
  console.log(`serving ${realpathSync(resolve(dir))} at http://127.0.0.1:${server.port}${suffix}`);
}
