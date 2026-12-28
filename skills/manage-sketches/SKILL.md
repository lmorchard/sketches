---
name: manage-sketches
description: Manage the sketches.lmorchard.com gallery — add new sketches, harvest frozen artifacts from prior repos, render previews, build, and deploy via outpost-publish. Use when working in the lmorchard/sketches repository or when asked about the sketches outpost.
---

# Managing the sketches outpost

sketches.lmorchard.com is a gallery of frozen web-tech and generative-art
sketches. Each sketch is a **self-contained artifact folder** committed to
this repo; the site generator never builds sketch code — it reads
`card.json` metadata, mirrors the artifact trees into `dist/`, and renders
a gallery index.

Live site: https://sketches.lmorchard.com/ (aerostat02, `/srv/www/sketches.lmorchard.com`)

## Repository layout

```
build.js                  # the static site generator (never builds sketch code)
site/
  layout.html             # gallery page template with {{PLACEHOLDER}} slots
  site.css                # gallery-specific styles (on outpost-design tokens)
  outpost.css             # vendored verbatim from lmorchard/outpost-design
  maze.js                 # vendored background pattern generator
  search.js               # client-side gallery text filter
  fragments/              # vendored nav/branding/favicon HTML from outpost-design
sketches/                 # THE ARTIFACTS — frozen, path-relative, host-agnostic
  <YYYY>/<slug>/          # each sketch: index.html + card.json (+ any assets)
  assets/ lib/ vendor/    # shared trees the artifacts reference relatively
tools/
  new-sketch.sh           # scaffold a new sketch folder
  harvest.js              # salvage a sketch from a prior gh-pages checkout
  render-previews.py      # headless preview screenshots via playwright
  render-wasm-preview.py  # one-off: render wasm-play's dormant draw loop
  diagnose-console.py     # playwright console-error sweep over all sketches
```

## The artifact contract

A sketch is a folder under `sketches/<YYYY>/<slug>/` containing:

- `index.html` — entry point (or whatever `card.json` says in `entry`)
- `card.json` — gallery metadata:

```json
{
  "title": "The Hunting Horizon",
  "description": "One or two honest sentences.",
  "date": "2025-06-15",
  "tags": ["p5.js", "generative"],
  "preview": "preview.png",
  "source": "https://github.com/lmorchard/sketches-v03/tree/main/src/sketches/HuntingHorizon",
  "entry": "index.html"
}
```

Rules that keep the site honest:

1. **All references must be relative.** No absolute paths, no hostnames —
   the artifacts must work from any static host and from `file://`.
2. **No CDN links.** If a sketch needs a library, vendor it into
   `sketches/vendor/` and reference it relatively. (hackcombat's original
   `@latest` jsdelivr tags were a timebomb; they are vendored now.)
3. **Artifacts are frozen.** Never edit a harvested sketch's behavior to
   fit the gallery. Build-time garnish (OG tags, header bar) is applied to
   the `dist/` copy by `build.js`, never to the source.
4. **`preview` is relative to the sketch folder** (e.g. `preview.png` or
   `../../assets/shot.png`), not repo-relative. A wrong prefix here is the
   most common card bug — the gallery `<img>` will 404.

## Adding a new sketch

```bash
tools/new-sketch.sh <slug>     # scaffolds sketches/<current-year>/<slug>/ from _template/
```

Then fill in `card.json`, drop the sketch files in, and reference shared
deps via the existing `sketches/lib/`, `sketches/vendor/`, or
`sketches/assets/` trees with climbing relative paths (`../../vendor/...`).

## Harvesting from a prior repo

`tools/harvest.js` salvages sketches from a local checkout of an old
gh-pages branch:

```bash
git clone --branch gh-pages --depth 1 https://github.com/lmorchard/sketches-v0N.git /tmp/src
node tools/harvest.js /tmp/src <year> <slug|all>
```

It maps the module graph, rebalances climbing relative paths per nesting
depth, and carries over shared root trees. It does NOT copy screenshot PNGs
or card metadata — check the source repo for `assets/*.png` and write
`card.json` by hand afterwards. Known harvest hazards:

- **Malformed attributes:** the harvest rewrites `href`/`src` values; a
  truncated `<link rel="top" href="/>` once swallowed `<body>` and broke
  every sketch page. After harvesting, grep for `href="/>` and fix.
- **Missing binaries:** verify every `preview` in every new card.json
  resolves on disk before deploying.

## Previews

Cards without a `preview` render an empty tile. To fix:

```bash
# serve dist locally, then render 1280x720 screenshots:
python3 -m http.server 8931 --directory dist &
python3 tools/render-previews.py
```

Check variance before trusting a render (`tools/render-previews.py` writes
`preview.png` next to each card). A near-black frame usually means the
sketch needs interaction or its draw loop is dormant (see
`render-wasm-preview.py` for the inject-at-render-time pattern that keeps
the frozen artifact untouched).

## Build and verify

```bash
rm -rf dist && node build.js        # builds the gallery + garnishes entry pages
python3 tools/diagnose-console.py   # must report {} — zero console errors
```

`build.js` also:
- substitutes `{{OUTPOST_NAV}}` / `{{OUTPOST_BRANDING}}` / `{{OUTPOST_FAVICON}}`
  from `site/fragments/` (vendored from lmorchard/outpost-design — re-copy
  the fragment files when the network list changes there)
- injects OG/twitter meta and a back-to-gallery header bar into each
  sketch's entry page **in dist/ only**

Verify in a real browser via `agent-browser` before deploying: gallery
cards, search filter, one sketch page's header bar and canvas.

## Deploy

Deployment is manual from myriad-docker (no cron):

```bash
# from this repo:
tar czf /tmp/dist.tar.gz -C dist . && scp /tmp/dist.tar.gz myriad-docker:~/sketches-dist.tar.gz

# on myriad-docker:
cd ~/docker/linkding-companion/out/sketches.lmorchard.com && rm -rf ./* && tar xzf ~/sketches-dist.tar.gz
cd ~/docker/linkding-companion && docker compose run --rm --no-deps outpost-publish publish --config /config/sites.yaml sketches.lmorchard.com
```

The deploy key `~/.ssh/sketches-deploy` (myriad-docker) is rrsync-jailed to
`/srv/www/sketches.lmorchard.com` by ansible (`lmorchard-homelab` repo,
`inventory/group_vars/web.yml`, `roles/staticsites`). If publishing fails
with permission denied, check the homelab ansible state, not the key.

After deploying, verify live: index 200, all sketch pages 200, no console
errors, OG image resolves.

## Design system

The site wears the lmorchard.com outpost uniform: `outpost.css` tokens,
sheet layout, mini-masthead, outposts nav, maze background. The sketches
accent is **lime** (`--hue-lime`, `#50fa7b`), set in `site.css` by
overriding `--theme-accent`. Style changes belong in `site.css` (gallery
concerns) or `outpost-design` (fleet concerns) — not inline.