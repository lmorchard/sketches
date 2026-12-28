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

  fs.writeFileSync(path.join(DIST, "index.html"), renderIndex(sketches));
  console.log(`built dist/ with ${sketches.length} sketches`);
}

main();