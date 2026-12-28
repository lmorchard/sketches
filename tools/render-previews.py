#!/usr/bin/env python3
"""Render preview screenshots for sketches that lack them.

Uses playwright chromium against the local dist/ served over http.
Each sketch page is loaded, allowed to animate briefly, then screenshotted
at 1280x720 (16:9 gallery thumb ratio).
"""
import sys, time
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8931"
OUT = "/home/lmorchard/.decafclaw/decafclaw/workspace/projects/sketches/sketches"

# (url-path, output-relative-path, settle-seconds)
TARGETS = [
    ("2021/fonts/", "2021/fonts/preview.png", 3),
    ("2021/hackcombat/", "2021/hackcombat/preview.png", 5),
    ("2021/nodes/", "2021/nodes/preview.png", 4),
    ("2021/p5-play/", "2021/p5-play/preview.png", 4),
    ("2021/sprites/", "2021/sprites/preview.png", 4),
    ("2021/wasm-play/", "2021/wasm-play/preview.png", 5),
    ("2025/HuntingHorizon/", "2025/HuntingHorizon/preview.png", 5),
    ("2025/VectorAvatar/", "2025/VectorAvatar/preview.png", 4),
]

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox", "--use-gl=swiftshader"])
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        for url_path, out_rel, settle in TARGETS:
            url = f"{BASE}/{url_path}"
            try:
                page.goto(url, wait_until="load", timeout=20000)
                page.wait_for_timeout(settle * 1000)
                page.screenshot(path=f"{OUT}/{out_rel}")
                print(f"OK  {out_rel}")
            except Exception as e:
                print(f"ERR {out_rel}: {e}", file=sys.stderr)
        browser.close()

if __name__ == "__main__":
    main()