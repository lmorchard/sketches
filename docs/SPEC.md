# sketches site — SPEC

## Problem

Three prior attempts (sketches-v01/02/03) each picked a build system, built the
site and the sketches in one pass, and stalled when that bundler generation aged
out (Snowpack EOL, Vite churn, hand-rolled esbuild). The shared build was the
joint that wouldn't hold load: every site-tool choice held every sketch build
hostage.

## Decision

Separate the two builds entirely, and freeze the artifact.

1. **A sketch is a folder, not a build target.** Each sketch directory under
   `sketches/` is self-contained: its own deps, its own emitted static files. It
   is committed and served as-is. The site never invokes a sketch's build.
2. **The site build only reads `card.json`.** It scans the tree for metadata
   cards, renders a gallery/list with previews, wires client-side search
   (Pagefind, matching linkding-ssg), and emits `dist/`. No sketch code is built.
3. **Old sketches need no rebuild.** Capture a working build once, preserve it.
4. **No shared sketch library.** Code-reuse across sketches was the v01 failure
   mode. Each sketch vendors what it needs. Duplication is accepted; coupling is
   avoided.
5. **Path-relative, host-agnostic artifacts.** Every committed file uses relative
   paths (`./`, `../`) so the folder can be served from any host or subpath with
   no rewrite. (v02's baked-in `/sketches-v02/` absolute paths are the cautionary
   tale; harvested artifacts get rewritten to relative on ingest.)

## card.json schema

```jsonc
{
  "title": "Human-readable sketch name",
  "description": "One or two sentences shown on the gallery card.",
  "date": "2026-12-27",          // used for ordering; also the YYYY dir convention
  "tags": ["pixi", "wasm"],       // optional; feeds search + filter chips later
  "preview": "preview.png",       // optional; relative path to a thumbnail, else index.html screenshot
  "source": "https://github.com/...", // optional; link to source repo/folder
  "entry": "index.html"           // optional; defaults to index.html
}
```

The card lives at the sketch folder root, next to the entry point. The gallery
reads `preview` (or falls back to the first image found) for the thumbnail.

## Onboarding

`tools/new-sketch.sh <slug>` copies `_template/` into
`sketches/<current-year>/<slug>/` with a prefilled card. Adding a sketch is then:
edit the folder, build it, commit the frozen output.

## Hosting

sketches.lmorchard.com, served by the outpost fleet: `outpost-publish` rsyncs
`dist/` to `/srv/www/sketches.lmorchard.com` on aerostat02 over an isolated
ed25519 deploy key; Caddy terminates TLS and proxies. This matches the existing
links/wishlist/tools/mixtapes outposts.

## Search

Pagefind (static, no backend, already proven on linkding-ssg) indexes the built
gallery. No runtime service dependency — consistent with the outpost philosophy
that sites keep serving when the basement is dark.