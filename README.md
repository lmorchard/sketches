# sketches

A static outpost site hosting little web "sketches" — generative-art and web-tech
explorations. Served at **sketches.lmorchard.com**.

This repo is the *consolidated* successor to the sketches-v01/v02/v03 attempts,
which each cycled through a different build system (Snowpack → Vite → hand-rolled
esbuild) and stalled. The fix is structural, not a better unified build:

- **Sketch builds are separate from the site build.** A sketch owns its build. The
  site never builds sketch code.
- **A sketch is a frozen artifact folder.** Each sketch produces a self-contained
  directory of static files that gets **committed** and served as-is. Old sketches
  are never rebuilt — capture a working build once and preserve it.
- **Code-reuse across sketches is deliberately avoided.** It was the mistake that
  sank v01. Every sketch is independent; adding one is a copy-a-folder job.

## Layout

```
sketches/
  sketches/            # one frozen artifact folder per sketch
    YYYY/
      <slug>/
        card.json      # metadata card — the contract the site reads
        index.html     # entry point (or whatever the sketch's build emits)
        ...            # the sketch's own assets, deps, wasm, etc.
  _template/           # copy-paste starting point for a new sketch
    card.json
    index.html
  tools/
    new-sketch.sh      # scaffold a new sketch folder
  site/                # site generator source (templates, assets)
  dist/                # GENERATED — do not edit or commit; published by outpost-publish
  build.js             # the site generator
```

## The contract

A sketch is "done" when it contributes a folder under `sketches/` containing a
`card.json` (see `_template/card.json` for the schema) and an entry point. That's
the whole interface. The site generator scans for `card.json` files and renders the
gallery, previews, and search index from them.

To add a sketch:

```sh
tools/new-sketch.sh my-cool-sketch
# edit sketches/<auto-year>/my-cool-sketch/...
# build it however you like, emit static files into the folder
```

To build the site:

```sh
node build.js          # writes dist/ from card.json + sketch folders
```

## Deploy

Follows the outpost fleet convention: `outpost-publish` rsyncs `dist/` to
`/srv/www/sketches.lmorchard.com` on aerostat02 over an isolated deploy key;
Caddy terminates TLS. Sketch artifacts are served exactly as committed.

## History (salvage)

The first two committed artifacts are lifted from the frozen gh-pages builds of
the prior attempts:

- `sketches/2022/*` — from `lmorchard/sketches-v02` gh-pages (Vite output; absolute
  asset paths rewritten to be relative on harvest).
- v01 artifacts are relative-path portable and will be lifted next.

See `docs/SPEC.md` for the full design rationale.