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
  return layout
    .replace("{{COUNT}}", String(sorted.length))
    .replace("{{CARDS}}", cards);
}

const DEFAULT_LAYOUT = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>sketches</title>
  <link rel="stylesheet" href="./site.css">
  <link data-pagefind-filter="all" href="#" hidden>
</head>
<body>
  <header>
    <h1>sketches</h1>
    <p class="sub">little web-tech &amp; generative-art explorations &mdash; {{COUNT}} sketches</p>
    <input data-pagefind-filter="tag" id="search" type="search" placeholder="search sketches...">
  </header>
  <main>
    <ul class="gallery">
{{CARDS}}
    </ul>
  </main>
</body>
</html>`;

function main() {
  rmrf(DIST);
  fs.mkdirSync(DIST, { recursive: true });

  // Copy site chrome (css, search script) into dist/.
  if (fs.existsSync(SITE_DIR)) {
    for (const f of fs.readdirSync(SITE_DIR)) {
      const s = path.join(SITE_DIR, f);
      if (fs.statSync(s).isFile()) fs.copyFileSync(s, path.join(DIST, f));
    }
  }

  const sketches = findCards(SKETCHES_DIR);
  for (const s of sketches) {
    copyDir(s.dir, path.join(DIST, s.rel));
  }

  // Copy any shared, non-sketch asset trees (e.g. a Vite assets/ folder that
  // sketches reference via ../assets/). Such a tree is a top-level entry under
  // sketches/ that is NOT a sketch folder (no card.json) and contains only
  // static asset files. We place it at the sketches root of dist/ AND, to make
  // ../assets/ resolve from a sketch nested under a year dir, also drop a copy
  // inside each year dir. The reference depth is whatever the sketch author
  // baked in; we cover the common cases by mirroring the tree one level up from
  // every sketch folder that uses a ../assets/ style reference.
  const sharedAssets = [];
  for (const entry of fs.readdirSync(SKETCHES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(SKETCHES_DIR, entry.name);
    if (fs.existsSync(path.join(sub, "card.json"))) continue; // a sketch
    const files = fs.readdirSync(sub);
    const looksLikeAssets =
      files.length > 0 &&
      files.every((f) =>
        /\.(js|css|png|jpg|jpeg|gif|svg|webp|mp4|webm|ogg|mp3|wav|json|html)$/i.test(f)
      );
    if (looksLikeAssets) sharedAssets.push(entry.name);
  }
  for (const name of sharedAssets) {
    // Place the tree inside each year dir so ../assets/ from a sketch resolves.
    // (If a sketch ever sits directly at the sketches root, its own folder copy
    // already carries whatever it needs; the year-dir mirror covers the nested
    // case, which is the convention.)
    let placed = false;
    for (const s of sketches) {
      const yearDir = path.dirname(path.join(DIST, s.rel));
      const target = path.join(yearDir, name);
      if (!fs.existsSync(target)) {
        copyDir(path.join(SKETCHES_DIR, name), target);
        placed = true;
      }
    }
    if (placed) console.log(`copied shared asset tree: ${name}/`);
  }

  fs.writeFileSync(path.join(DIST, "index.html"), renderIndex(sketches));
  console.log(`built dist/ with ${sketches.length} sketches`);
}

main();