#!/usr/bin/env node
/**
 * sketches site generator.
 *
 * Reads every card.json under sketches/, copies the sketch folder verbatim into
 * dist/, and renders a gallery index page. It never builds sketch code.
 *
 * Usage: node build.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const SKETCHES_DIR = path.join(ROOT, "sketches");
const DIST = path.join(ROOT, "dist");
const SITE_DIR = path.join(ROOT, "site");

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

/** Find all card.json files under sketches/, return sorted sketch descriptors. */
function findCards(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(dir, entry.name);
    // A card.json at this level means this is a sketch folder.
    const cardPath = path.join(sub, "card.json");
    if (fs.existsSync(cardPath)) {
      const card = JSON.parse(fs.readFileSync(cardPath, "utf8"));
      out.push({ dir: sub, rel: path.relative(SKETCHES_DIR, sub), card });
    } else {
      out.push(...findCards(sub));
    }
  }
  return out;
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SITE_ORIGIN = "https://sketches.lmorchard.com";

/**
 * Post-process a sketch's entry HTML in dist/: inject OG/social metadata
 * from its card.json and a minimal header bar linking back to the gallery.
 * Sketch artifacts stay frozen in sketches/ — this only touches dist/.
 */
function garnishEntry(sketch) {
  const entryName = sketch.card.entry || "index.html";
  // Operate on the dist/ copy, never the frozen source artifact.
  const entryPath = path.join(DIST, sketch.rel, entryName);
  if (!fs.existsSync(entryPath)) return;
  let html = fs.readFileSync(entryPath, "utf8");
  if (html.includes("data-sketch-gallery")) return; // already garnished

  // Strip stale source OG/social tags baked into the original artifact so
  // the ones we inject from card.json are authoritative (crawlers use the
  // first og:image they find).
  html = html.replace(/<meta\b[^>]*\bproperty=["']og:[^"']*["'][^>]*>/gi, "");
  html = html.replace(/<meta\b[^>]*\bname=["']twitter:card["'][^>]*>/gi, "");

  // Retire the old v01 chrome: lib/sketch.js injects a floating
  // ⇧/ⓘ nav bar that duplicates the gallery header bar (and its
  // home button points at the dead rel=top link). Strip the script tag
  // so the artifacts stay frozen but the dist copies skip the old nav.
  html = html.replace(/<script\b[^>]*\bsrc=["'][^"']*lib\/sketch\.js["'][^>]*><\/script>/gi, "");

  const title = sketch.card.title || entryName;
  const desc = sketch.card.description || "";
  // Preview URL: absolute so social crawlers can fetch it.
  let ogImage = "";
  if (sketch.card.preview) {
    ogImage = `${SITE_ORIGIN}/${sketch.rel}/${sketch.card.preview}`;
  }
  const ogTags = [
    `<meta property="og:title" content="${esc(title)}">`,
    desc ? `<meta property="og:description" content="${esc(desc)}">` : "",
    `<meta property="og:type" content="website">`,
    `<meta property="og:url" content="${SITE_ORIGIN}/${sketch.rel}/${entryName}">`,
    ogImage ? `<meta property="og:image" content="${esc(ogImage)}">` : "",
    `<meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">`,
  ].filter(Boolean).join("\n    ");

  // Header bar: a fixed overlay strip pinned to the top of the viewport.
  // Being out of flow, it cannot displace canvases (no scrollbar) or
  // squash controls; the marker script offsets top-pinned overlays past
  // it and nudges scrollable pages down by its height.
  const depth = sketch.rel.split("/").length; // e.g. 2021/balls -> 2
  const root = "../".repeat(depth);
  const bar = `
  <div data-sketch-gallery style="position:fixed;top:0;left:0;right:0;z-index:999999;display:flex;align-items:center;gap:10px;padding:6px 14px;background:color-mix(in srgb, var(--theme-sheet-bg, #1e1b29) 92%, transparent);border-bottom:1px solid var(--theme-border, #353147);font-family:'JetBrains Mono',ui-monospace,monospace;font-size:12px;">
    <a href="${root}" style="color:#50fa7b;text-decoration:none;font-weight:600;">🎨 sketches.lmorchard.com</a>
    <span style="color:#797593;">/</span>
    <span style="color:#b9b5ce;">${esc(title)}</span>
    <a href="${root}" style="margin-left:auto;color:#797593;text-decoration:none;">← back to gallery</a>
  </div>`;

  // body margin reset only — the bar is fixed, so no padding or height
  // games: those displace or squash content. Tweakpane (.tp-dfwv) is shifted
  // as a single outer box; its internals must never be touched.
  const offsetCss = `
  <style data-sketch-gallery-offset>
    body { margin: 0; }
    .tp-dfwv { top: calc(var(--sg-bar-h, 30px) + 8px) !important; }
    [data-sketch-gallery-fixed] { top: calc(var(--sg-bar-h, 30px) + var(--sg-el-top, 0px)) !important; }
  </style>`;
  // Marker script:
  // 1. Shifts stats.js panels (direct body children containing canvas 80x48)
  //    down by BAR_H, preserving the spacing between draw/update panels.
  // 2. Shifts true fixed-position overlays near the top (excluding
  //    full-viewport backdrops and tweakpane internals).
  // Absolute-positioned content (#main, canvases) is never touched.
  const markerScript = `
  <script data-sketch-gallery-marker>
    (function () {
      var BAR_H = 30;
      function markStats() {
        // stats.js sizes its canvases as 80*dpr × 48*dpr (device
        // pixels), so attribute width varies with display scaling.
        // Match on computed CSS size (always 80x48 px) instead.
        document.querySelectorAll('canvas').forEach(function (c) {
          var cs = getComputedStyle(c);
          if (parseFloat(cs.width) !== 80 || parseFloat(cs.height) !== 48) return;
          var el = c.parentElement;
          if (!el || el.tagName !== 'DIV') return;
          if (el.hasAttribute('data-sketch-gallery-stats')) return;
          if (el.style.position !== 'absolute' && getComputedStyle(el).position !== 'absolute') return;
          var curTop = parseFloat(el.style.top || getComputedStyle(el).top);
          if (!isNaN(curTop)) {
            el.style.top = (curTop + BAR_H) + 'px';
            el.setAttribute('data-sketch-gallery-stats', '');
          }
        });
      }
      function markFixed() {
        var innerH = window.innerHeight;
        document.querySelectorAll('body *').forEach(function (el) {
          if (el.hasAttribute('data-sketch-gallery')) return;
          if (el.hasAttribute('data-sketch-gallery-fixed')) return;
          if (el.closest('.tp-dfwv')) return;
          var cs = getComputedStyle(el);
          if (cs.position !== 'fixed') return;
          var r = el.getBoundingClientRect();
          if (r.height > innerH - BAR_H - 2) return;
          var top = parseFloat(cs.top);
          if (!isNaN(top) && top >= 0 && top < BAR_H) {
            el.style.setProperty('--sg-el-top', cs.top);
            el.setAttribute('data-sketch-gallery-fixed', '');
          }
        });
      }
      function mark() {
        markStats();
        markFixed();
      }
      // stats.js / tweakpane are created by deferred ES modules that
      // append their DOM *after* load — a fixed timer can fire before
      // they exist. Watch for node additions and re-run on each one.
      var observer = new MutationObserver(function (mutations) {
        if (mutations.some(function (m) { return m.addedNodes.length > 0; })) {
          mark();
        }
      });
      function watchBody() {
        if (document.body) {
          observer.observe(document.body, {childList: true, subtree: true});
        } else {
          setTimeout(watchBody, 20);
        }
      }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { setTimeout(mark, 30); });
      } else {
        setTimeout(mark, 30);
      }
      setTimeout(mark, 400);
      setTimeout(mark, 1200);
      watchBody();
    })();
  </script>`;

  if (html.includes("</head>")) {
    html = html.replace("</head>", `    ${ogTags}${offsetCss}\n  </head>`);
  } else if (html.includes("<head>")) {
    html = html.replace("<head>", `<head>\n    ${ogTags}${offsetCss}`);
  } else {
    html = ogTags + offsetCss + "\n" + html;
  }
  // Single insertion point: marker script + bar together, right after <body>.
  if (html.includes("<body")) {
    html = html.replace(/<body([^>]*)>/, (m, attrs) => `<body${attrs}>${markerScript}${bar}`);
  } else {
    html = markerScript + bar + html;
  }
  fs.writeFileSync(entryPath, html);
}

function renderIndex(sketches) {
  // Newest first.
  const sorted = [...sketches].sort((a, b) =>
    (b.card.date || "").localeCompare(a.card.date || "")
  );
  const cards = sorted
    .map((s) => {
      const preview = s.card.preview
        ? `<img class="thumb" src="${esc(s.rel)}/${esc(s.card.preview)}" alt="">`
        : `<div class="thumb thumb-empty">no preview</div>`;
      const tags = (s.card.tags || [])
        .map((t) => `<span class="tag">${esc(t)}</span>`)
        .join("");
      const source = s.card.source
        ? `<a class="source" href="${esc(s.card.source)}">Source</a>`
        : "";
      const entry = s.card.entry || "index.html";
      return `      <li class="card">
        <a class="image" href="${esc(s.rel)}/${esc(entry)}">${preview}</a>
        <section class="meta">
          <a class="title" href="${esc(s.rel)}/${esc(entry)}">${esc(s.card.title)}</a>
          <p class="desc">${esc(s.card.description)}</p>
          <time datetime="${esc(s.card.date)}">${esc(s.card.date)}</time>
          ${tags}
          ${source}
        </section>
      </li>`;
    })
    .join("\n");

  const layoutPath = path.join(SITE_DIR, "layout.html");
  const layout = fs.existsSync(layoutPath)
    ? fs.readFileSync(layoutPath, "utf8")
    : DEFAULT_LAYOUT;
  // Substitute shared outpost fragments (nav, branding, favicon) vendored
  // from lmorchard/outpost-design under site/fragments/. Single source of
  // truth for the network list lives in AllOutposts(); re-vendor the
  // fragments to pick up changes.
  const frag = (name) => {
    const p = path.join(SITE_DIR, "fragments", name);
    return fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim() : "";
  };
  return layout
    .replace("{{COUNT}}", String(sorted.length))
    .replace("{{CARDS}}", cards)
    .replaceAll("{{OUTPOST_NAV}}", frag("nav.html"))
    .replaceAll("{{OUTPOST_BRANDING}}", frag("branding.html"))
    .replaceAll("{{OUTPOST_FAVICON}}", frag("favicon.html"));
}

const DEFAULT_LAYOUT = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>sketches</title>
  <link rel="stylesheet" href="./site.css">
</head>
<body data-pagefind-body>
  <header>
    <h1>sketches</h1>
    <p class="sub">little web-tech &amp; generative-art explorations &mdash; {{COUNT}} sketches</p>
    <input id="search" type="search" placeholder="search sketches...">
  </header>
  <main>
    <ul class="gallery">
{{CARDS}}
    </ul>
  </main>
  <script src="./search.js"></script>
</body>
</html>`;

function main() {
  rmrf(DIST);
  fs.mkdirSync(DIST, { recursive: true });

  // Copy site chrome (css, scripts) into dist/. layout.html is a build-time
  // template, not site content — never serve it.
  if (fs.existsSync(SITE_DIR)) {
    for (const f of fs.readdirSync(SITE_DIR)) {
      if (f === "layout.html") continue;
      const s = path.join(SITE_DIR, f);
      if (fs.statSync(s).isFile()) fs.copyFileSync(s, path.join(DIST, f));
      else if (f === "pagefind") copyDir(s, path.join(DIST, "pagefind"));
    }
  }

  const sketches = findCards(SKETCHES_DIR);

  // Mirror the entire sketches/ tree verbatim into dist/. This preserves
  // whatever relative structure the sketches assume (shared assets/, nested
  // vendor/ deps, wasm siblings) without the generator guessing at it. The
  // generator's only job beyond copying is rendering the index.
  copyDir(SKETCHES_DIR, DIST);

  // Garnish each sketch's entry page in dist/ with OG metadata and a
  // back-to-gallery header bar. Source artifacts stay frozen.
  for (const s of sketches) garnishEntry(s);

  fs.writeFileSync(path.join(DIST, "index.html"), renderIndex(sketches));
  console.log(`built dist/ with ${sketches.length} sketches`);
}

main();