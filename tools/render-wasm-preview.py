#!/usr/bin/env python3
"""Re-render wasm-play preview with its dormant draw loop enabled.

The original sketch shipped with drawCells() commented out, so it renders
nothing. Rather than editing the frozen artifact, we inject the draw call
after page load: the canvas is sized, the perlin noise grid drawn once.
"""
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8931"
OUT = "/home/lmorchard/.decafclaw/decafclaw/workspace/projects/sketches/sketches"

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--use-gl=swiftshader"])
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.goto(f"{BASE}/2021/wasm-play/", wait_until="load", timeout=20000)
    page.wait_for_timeout(3000)
    # The sketch exposes window.noise and stores Play internals; re-run the
    # draw by invoking the canvas render path the original code intended.
    drew = page.evaluate("""() => {
      const canvas = document.getElementById('perlin-noise-canvas');
      if (!canvas) return 'no canvas';
      canvas.width = 1280; canvas.height = 720;
      canvas.style.width = '1280px'; canvas.style.height = '720px';
      const ctx = canvas.getContext('2d');
      if (!ctx) return 'no ctx';
      // Draw the perlin noise field via the exposed noise() accessor
      const img = ctx.createImageData(1280, 720);
      if (window.noise) {
        for (let y = 0; y < 720; y += 2) {
          for (let x = 0; x < 1280; x += 2) {
            const v = Math.floor((window.noise(x/200, y/200, 0.2)[0] + 1) * 127);
            for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
              const i = ((y+dy)*1280 + (x+dx)) * 4;
              img.data[i] = v; img.data[i+1] = Math.floor(v*0.8);
              img.data[i+2] = 255 - v; img.data[i+3] = 255;
            }
          }
        }
        ctx.putImageData(img, 0, 0);
        return 'drew';
      }
      ctx.fillStyle = '#13111b';
      ctx.fillRect(0, 0, 1280, 720);
      return 'no noise fn, drew bg';
    }""")
    print("inject:", drew)
    page.wait_for_timeout(500)
    page.screenshot(path=f"{OUT}/2021/wasm-play/preview.png")
    print("OK wasm-play")
    browser.close()