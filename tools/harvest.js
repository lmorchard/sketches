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

// Shared trees and site-chrome files that live at the sketches/ root after
// harvest and that sketches reference via climbing relative paths. In the
// SOURCE gh-pages checkout these sit at the repo root (SRC/lib, SRC/vendor,
// SRC/index.css, ...), so a climbing ref is "shared" when it resolves to a
// path under SRC whose first segment is one of these names.
const SHARED_TREES = ["assets", "lib", "vendor", "dist", "fonts", "images"];
const SITE_CHROME = ["index.css", "sketch.css", "twiddles.js", "p5-utils.js"];

function rewriteRef(ref, srcDir, newDepth) {
  if (/^https?:/.test(ref)) return null;
  const resolved = path.normalize(path.join(SRC, srcDir, ref));
  const rel = path.relative(SRC, resolved);
  if (rel.startsWith("..")) return null;
  const parts = rel.split(path.sep);
  const first = parts[0];
  const isTree = SHARED_TREES.includes(first);
  const isChrome = SITE_CHROME.includes(first);
  if (!isTree && !isChrome) return null;
  // twiddles.js / p5-utils.js live under SRC/sketches/, not SRC root.
  if (first === "twiddles.js" || first === "p5-utils.js") {
    return "../".repeat(newDepth) + "sketches/" + first;
  }
  return "../".repeat(newDepth) + parts.join("/");
}

function harvestSketch(name, srcSketch, cardData) {
  // name is like "09/flocking-boids" or "2021/codesketchtober/day01". The year
  // dir already carries the year, so the slug is the leaf path below it, with
  // "/" kept so nesting depth (and thus relative-ref depth) is preserved.
  const segs = name.split("/").filter(Boolean);
  const rel = segs[0] === YEAR ? segs.slice(1) : segs;
  const dest = path.join(DEST_ROOT, rel.join("/"));
  if (fs.existsSync(dest)) {
    console.log("skip (exists):", dest);
    return;
  }
  const depth = 1 + rel.length; // climbs from sketches/<year>/<rel...>/ to sketches/

  // Copy the sketch's own tree verbatim first.
  copyTree(srcSketch, dest, null);

  // Rewrite HTML files: resolve each climbing ref against the source location,
  // rewrite if it lands in a shared tree.
  const relDir = (absDir) => path.relative(SRC, absDir);
  const rewriteHtml = (srcFile, destFile) => {
    if (!fs.existsSync(srcFile)) return;
    const srcDir = relDir(path.dirname(srcFile));
    let text = fs.readFileSync(srcFile, "utf8");
    const refRe = /(["'])((?:\.\.\/)+[^"']+)\1/g;
    text = text.replace(refRe, (whole, q, ref) => {
      const rewritten = rewriteRef(ref, srcDir, depth);
      return rewritten ? q + rewritten + q : whole;
    });
    fs.writeFileSync(destFile, text);
  };
  const srcHtmlFile = path.join(srcSketch, "index.html");
  const destHtmlFile = path.join(dest, "index.html");
  if (fs.existsSync(srcHtmlFile)) rewriteHtml(srcHtmlFile, destHtmlFile);

  // Now walk the JS module graph and rewrite every climbing ref that points at
  // a shared tree, resolving each against its ORIGINAL source location.
  const seen = new Set();
  const walkJs = (srcFile, destFile) => {
    if (seen.has(destFile)) { return; }
    seen.add(destFile);
    if (!/\.(js|mjs)$/.test(srcFile) || !fs.existsSync(srcFile)) return;
    // Only rewrite files that live inside this sketch's own dest tree; refs
    // that resolve into shared trees are rewritten in place, not followed.
    if (!destFile.startsWith(dest + path.sep))return;
    const srcDir = relDir(path.dirname(srcFile));
    let text = fs.readFileSync(srcFile, "utf8");
    // Collect sibling imports from the ORIGINAL text before rewriting, so the
    // follow-up resolution uses source-relative paths, not rewritten ones.
    const origImports = [...text.matchAll(/(?:from|import)\s*["'](\.[^"']+)["']/g)].map((m) => m[1]);
    const refRe = /(["'])((?:\.\.\/)+[^"']+)\1/g;
    text = text.replace(refRe, (whole, q, ref) => {
      const rewritten = rewriteRef(ref, srcDir, depth);
      return rewritten ? q + rewritten + q : whole;
    });
    fs.writeFileSync(destFile, text);
    // Follow sibling imports within the sketch (resolve against source dir).
    const base = path.dirname(destFile);
    for (const ref of origImports) {
      const srcTarget = path.normalize(path.join(SRC, srcDir, ref));
      const destTarget = path.normalize(path.join(base, ref));
      if (fs.existsSync(srcTarget) && fs.statSync(srcTarget).isFile()) {
        walkJs(srcTarget, destTarget);
      }
    }
  };
  // Entry points: every js file the sketch's HTML loads, plus index.js.
  const entryHtml = path.join(dest, "index.html");
  const srcHtml = path.join(srcSketch, "index.html");
  if (fs.existsSync(srcHtml)) {
    const html = fs.readFileSync(srcHtml, "utf8");
    for (const m of html.matchAll(/<script[^>]+src="(\.[^"]+)"/g)) {
      const srcJs = path.normalize(path.join(srcSketch, m[1]));
      const destJs = path.normalize(path.join(dest, m[1]));
      walkJs(srcJs, destJs);
    }
  }
  const idxJs = path.join(dest, "index.js");
  if (fs.existsSync(idxJs)) walkJs(path.join(srcSketch, "index.js"), idxJs);

  makeCard(dest, cardData);
  console.log("harvested:", dest, `(depth ${depth})`);
}

function copyTree(src, dest, onFile) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyTree(s, d, onFile);
    else {
      fs.copyFileSync(s, d);
      if (onFile) onFile(d);
    }
  }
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
      // Slug = path below the year segment, nesting preserved (e.g.
      // "2021/codesketchtober/day01" -> "codesketchtober/day01").
      const segs = full.split("/").filter(Boolean);
      const rel = (segs[0] === YEAR ? segs.slice(1) : segs).join("/");
      if (WHICH === "all" || WHICH === full || WHICH === segs[segs.length - 1]) {
        // meta keys are last-two-segments; try both the full rel and that key.
        const card = meta[rel] || meta[segs.slice(-2).join("/")] || {};
        harvestSketch(rel || segs[segs.length - 1], d, {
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

// Copy shared top-level trees that sketches reference via relative paths.
for (const tree of SHARED_TREES) {
  const srcTree = path.join(SRC, tree);
  if (!fs.existsSync(srcTree)) continue;
  const destTree = path.join(ROOT, "sketches", tree);
  if (fs.existsSync(destTree)) {
    console.log(`shared tree already present, skipping: ${tree}/`);
    continue;
  }
  copyDir(srcTree, destTree);
  console.log(`copied shared tree: ${tree}/ -> sketches/${tree}/`);
}