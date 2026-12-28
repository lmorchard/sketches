#!/usr/bin/env python3
"""Load every sketch page headlessly and collect console errors + failed requests."""
import glob, json, os, sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8931"
ROOT = "/home/lmorchard/.decafclaw/decafclaw/workspace/projects/sketches"

# Discover sketch entry points from card.json files in dist
cards = sorted(glob.glob(f"{ROOT}/dist/*/*/card.json") + glob.glob(f"{ROOT}/dist/*/*/*/card.json"))
entries = []
for c in cards:
    d = json.load(open(c))
    entry = d.get("entry", "index.html")
    rel = os.path.relpath(os.path.dirname(c), f"{ROOT}/dist")
    entries.append((rel, entry, d.get("title", rel)))

report = {}
with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--use-gl=swiftshader"])
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    for rel, entry, title in entries:
        errors, failed = [], []
        def on_console(m):
            if m.type == "error": errors.append(m.text)
        def on_pageerror(e):
            errors.append(str(e))
        def on_requestfailed(r):
            failed.append(r.url)
        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("requestfailed", on_requestfailed)
        url = f"{BASE}/{rel}/{entry}"
        try:
            page.goto(url, wait_until="load", timeout=15000)
            page.wait_for_timeout(3000)
        except Exception as e:
            errors.append(f"NAV: {e}")
        if errors or failed:
            report[f"{rel}/{entry}"] = {
                "title": title,
                "errors": list(errors)[:5],
                "failed_requests": [f.split("8931")[-1] for f in failed][:5],
            }
        page.remove_listener("console", on_console)
        page.remove_listener("pageerror", on_pageerror)
        page.remove_listener("requestfailed", on_requestfailed)
    browser.close()

print(json.dumps(report, indent=1))