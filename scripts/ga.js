// Lightweight Google Analytics 4 loader + SPA/hash navigation tracker + runtime canonical URL hydrator
// Ported 1-1 from src/gtag.ts, src/main.tsx, and index.html.

function hydrateRuntimeUrls() {
  try {
    const origin = window.location.origin;
    const abs = (path) => {
      if (!path) return path;
      return path.indexOf("http") === 0
        ? path
        : origin + (path.charAt(0) === "/" ? path : "/" + path);
    };
    const isPlaceholder = (s) =>
      /https:\/\/jorgedelgadillo\.com\//.test(s || "") ||
      !/^https?:\/\//.test(s || "");

    const link = document.querySelector('link[rel="canonical"]');
    if (link && isPlaceholder(link.getAttribute("href"))) {
      link.href = origin + "/";
    }

    const ogUrl = document.querySelector('meta[property="og:url"]');
    if (ogUrl && isPlaceholder(ogUrl.getAttribute("content"))) {
      ogUrl.setAttribute("content", origin + "/");
    }

    for (const sel of [
      'meta[property="og:image"]',
      'meta[name="twitter:image"]',
    ]) {
      const m = document.querySelector(sel);
      if (m && !/^https?:\/\//.test(m.content)) {
        m.setAttribute("content", abs(m.content));
      }
    }

    const ld = document.querySelector('script[type="application/ld+json"]');
    if (ld) {
      const data = JSON.parse(ld.textContent || "{}");
      const nodes = data["@graph"] ? data["@graph"] : [data];
      for (const n of nodes) {
        if (!n || !n["@type"]) continue;
        const t = n["@type"];
        if (
          t === "Person" ||
          t === "WebSite" ||
          t === "ProfilePage" ||
          t === "WebPage"
        ) {
          if (isPlaceholder(n.url)) n.url = origin + "/";
        }
        if (t === "Person" && isPlaceholder(n.image)) {
          n.image = origin + "/avatar.jpg";
        }
      }
      ld.textContent = JSON.stringify(data);
    }
  } catch {
    // no-op
  }
}

function initAnalytics() {
  const meta = document.querySelector('meta[name="ga-id"]');
  const gaId = meta ? (meta.getAttribute("content") || "").trim() : "";

  const currentPath = () =>
    (location.pathname || "/") + (location.search || "") + (location.hash || "");

  const pageview = (path = currentPath()) => {
    if (!gaId) {
      console.warn("[GA] pageview skipped: missing GA_ID");
      return;
    }
    if (!window.gtag) {
      console.warn("[GA] pageview skipped: gtag not ready", { path });
      return;
    }
    const payload = {
      page_path: path,
      page_location: location.href,
      page_title: document.title,
    };
    console.debug("[GA] pageview", payload);
    window.gtag("event", "page_view", payload);
  };

  if (!gaId) {
    console.warn("[GA] Missing GA_ID / VITE_GA_ID; GA disabled");
    return;
  }

  if (!document.querySelector(`script[src*="${gaId}"]`)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
    script.addEventListener("load", () =>
      console.debug("[GA] gtag.js loaded", gaId)
    );
    script.addEventListener("error", (e) =>
      console.warn("[GA] gtag.js failed to load", e)
    );
    document.head.appendChild(script);

    window.dataLayer = window.dataLayer || [];
    const origPush = window.dataLayer.push
      ? window.dataLayer.push.bind(window.dataLayer)
      : undefined;

    window.gtag = function (...args) {
      try {
        console.debug("[GA] gtag call", args);
      } catch {
        // Ignore logging errors
      }
      if (window.dataLayer && origPush) {
        return origPush(args);
      }
      window.dataLayer = window.dataLayer || [];
      return window.dataLayer.push(args);
    };

    window.gtag("js", new Date());
    window.gtag("config", gaId, { send_page_view: false });
    console.debug("[GA] config sent", { gaId, send_page_view: false });
  }

  const initialPath = currentPath();
  console.debug("[GA] initial pageview dispatch", { path: initialPath });
  pageview(initialPath);

  window.addEventListener("hashchange", () => {
    const p = currentPath();
    console.debug("[GA] hashchange -> pageview", { path: p });
    pageview(p);
  });

  window.addEventListener("popstate", () => {
    const p = currentPath();
    console.debug("[GA] popstate -> pageview", { path: p });
    pageview(p);
  });

  const wrap = (fnName) => {
    const orig = history[fnName].bind(history);
    history[fnName] = function (data, unused, url) {
      const result = orig(data, unused, url);
      window.dispatchEvent(new Event("locationchange"));
      return result;
    };
  };
  wrap("pushState");
  wrap("replaceState");

  window.addEventListener("locationchange", () => {
    const p = currentPath();
    console.debug("[GA] locationchange -> pageview", { path: p });
    pageview(p);
  });
}

hydrateRuntimeUrls();
initAnalytics();
