#!/usr/bin/env node
/**
 * Harvest a frozen gh-pages build into the sketches/ layout.
 *
 * Usage: node tools/harvest.js <source-dir> <year> [slug-or-"all"]
 *
 * <source-dir> is a local checkout of a prior gh-pages branch (already cloned).
 * It rewrites absolute /<repo>/ paths to relative and emits a card.json per
 * sketch folder found under sketches/ in the source.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = process.argv[2];
const YEAR = process.argv[3];
const WHICH = process.argv[4] || "all";

if (!SRC || !YEAR) {
  console.error("usage: harvest.js <source-dir> <year> [slug|all]");
  process.exit(1);
}

const SRC_SKETCHES = path.join(SRC, "sketches");
const DEST_ROOT = path.join(ROOT, "sketches", YEAR);

// Detect the repo subpath (e.g. /sketches-v02/) from absolute asset refs in
// the source index.html. The repo base is the FIRST path segment after the
// leading slash; everything after it (assets/, etc.) must be preserved so
// relative resolution from a sketch folder works.
function detectBasePrefix() {
  const idx = path.join(SRC, "index.html");
  if (!fs.existsSync(idx)) return null;
  const html = fs.readFileSync(idx, "utf8");
  const m = html.match(/["'](\/[^"'?#]+\/[^"'?#]+\.(?:js|css))["']/);
  if (!m) return null;
  // e.g. "/sketches-v02/assets/index.js" -> "/sketches-v02/"
  const seg = m[1].split("/").filter(Boolean);
  return seg.length ? "/" + seg[0] + "/" : "/";
}

const BASE = detectBasePrefix();
console.log("detected base prefix:", BASE);

function rewriteFile(file, prefix) {
  if (!/\.(html|js|css|json)$/.test(file)) return;
  let text = fs.readFileSync(file, "utf8");
  const before = text;
  // Sketch folders live at sketches/<year>/<slug>/, so a reference to a shared
  // tree beside the year dirs (sketches/assets/) needs "../../" to climb out of
  // both the slug and the year dir.
  if (prefix) {
    text = text.split(prefix).join("../../");
  }
  if (text !== before) fs.writeFileSync(file, text);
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

function makeCard(sketchDir, cardData) {
  fs.writeFileSync(
    path.join(sketchDir, "card.json"),
    JSON.stringify(cardData, null, 2) + "\n"
  );
}

function harvestSketch(name, srcSketch, cardData) {
  // name is like "09/flocking-boids"; the year dir already carries the year,
  // so the folder slug is just the leaf name.
  const segs = name.split("/").filter(Boolean);
  const flat = segs[segs.length - 1];
  const dest = path.join(DEST_ROOT, flat);
  if (fs.existsSync(dest)) {
    console.log("skip (exists):", dest);
    return;
  }
  // Only copy the sketch's own files (HTML), not a shared assets tree.
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(srcSketch, { withFileTypes: true })) {
    if (entry.isFile()) {
      const s = path.join(srcSketch, entry.name);
      const d = path.join(dest, entry.name);
      fs.copyFileSync(s, d);
      rewriteFile(d, BASE);
    }
  }
  makeCard(dest, cardData);
  console.log("harvested:", dest);
}

// Parse metadata out of the source gallery index.html for each sketch link.
function parseGalleryMeta() {
  const idx = path.join(SRC, "index.html");
  if (!fs.existsSync(idx)) return {};
  const html = fs.readFileSync(idx, "utf8");
  const meta = {};
  // Grab each <li> block: title link, description, date, preview image, source.
  const liRe = /<li>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = liRe.exec(html))) {
    const block = m[1];
    const hrefM = block.match(/href="([^"]*\/index\.html)"/);
    const titleM = block.match(/class="title"[^>]*>([^<]*)</);
    const descM = block.match(/class="description"[^>]*>([^<]*)</);
    const imgM = block.match(/<img src="([^"]+)"/);
    const srcM = block.match(/class="source"[^>]*href="([^"]+)"/);
    const timeM = block.match(/<time datetime="([^"]+)"/);
    if (!hrefM || !titleM) continue;
    // Normalize the href to a slug key: take the last two path segments before
    // index.html (e.g. "2022/09/flocking-boids" -> "09/flocking-boids").
    const segs = hrefM[1].replace(/^\.\.\//, "").replace(/\/index\.html$/, "").split("/").filter(Boolean);
    const rel = segs.slice(-2).join("/");
    // Preview: turn an absolute "/<repo>/assets/x.png" into "../assets/x.png"
    // so it resolves from a sketch folder; strip any leading "./" otherwise.
    let preview = imgM ? imgM[1] : "";
    if (preview) {
      const mBase = preview.match(/^\/[^/]+\/(.+)$/);
      preview = mBase ? "../" + mBase[1] : preview.replace(/^\.\//, "");
    }
    // Date: keep just the YYYY-MM-DD from the ISO timestamp.
    const date = timeM ? timeM[1].slice(0, 10) : "";
    meta[rel] = {
      title: titleM[1].trim(),
      description: descM ? descM[1].trim() : "",
      preview: preview,
      source: srcM ? srcM[1] : "",
      date: date,
    };
  }
  return meta;
}

const meta = parseGalleryMeta();

if (!fs.existsSync(SRC_SKETCHES)) {
  console.error("no sketches/ dir in source:", SRC_SKETCHES);
  process.exit(1);
}

for (const entry of fs.readdirSync(SRC_SKETCHES, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const srcSketch = path.join(SRC_SKETCHES, entry.name);
  // Recurse to find leaf sketch folders (those with index.html).
  const walk = (d) => {
    const hasIndex = fs.existsSync(path.join(d, "index.html"));
    if (hasIndex) {
      const full = path.relative(SRC_SKETCHES, d);
      // Slug key = last two segments (e.g. "09/flocking-boids") to match meta.
      const segs = full.split("/").filter(Boolean);
      const rel = segs.slice(-2).join("/");
      if (WHICH === "all" || WHICH === full || WHICH === segs[segs.length - 1]) {
        const card = meta[rel] || {};
        harvestSketch(rel, d, {
          title: card.title || segs[segs.length - 1],
          description: card.description || "",
          date: card.date || YEAR + "-01-01",
          tags: [],
          preview: card.preview || "",
          source: card.source || "",
          entry: "index.html",
        });
      }
      return;
    }
    for (const sub of fs.readdirSync(d, { withFileTypes: true })) {
      if (sub.isDirectory()) walk(path.join(d, sub.name));
    }
  };
  walk(srcSketch);
}

// Copy the shared top-level assets/ tree (Vite hashed bundles) to the sketches
// ROOT (beside the year dir) so each sketch's ../assets/... references resolve.
const SRC_ASSETS = path.join(SRC, "assets");
if (fs.existsSync(SRC_ASSETS)) {
  const destAssets = path.join(ROOT, "sketches", "assets");
  copyDir(SRC_ASSETS, destAssets);
  // Inside the assets bundles, refs are sibling-relative (same dir), so strip
  // the absolute repo base entirely rather than prefixing "../".
  const walkAssets = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walkAssets(p);
      else if (/\.(js|css|html|json)$/.test(e.name)) {
        let text = fs.readFileSync(p, "utf8");
        const before = text;
        if (BASE) text = text.split(BASE).join("");
        if (text !== before) fs.writeFileSync(p, text);
      }
    }
  };
  walkAssets(destAssets);
  console.log("copied shared assets/ tree to sketches/assets/");
}