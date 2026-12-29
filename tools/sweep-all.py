from playwright.sync_api import sync_playwright
import json

entries = [
    "2021/balls", "2021/codesketchtober/day01", "2021/codesketchtober/day02",
    "2021/codesketchtober/day03", "2021/codesketchtober/day04",
    "2021/codesketchtober/day05", "2021/codesketchtober/day16",
    "2021/fonts", "2021/hackcombat", "2021/nodes", "2021/p5-play",
    "2021/sprites", "2021/vector-avatars", "2021/wasm-play",
    "2022/capsule-collision", "2022/crushbashsmash", "2022/flocking-boids",
    "2022/steering-boids", "2022/wandering-boids",
    "2025/HuntingHorizon", "2025/VectorAvatar",
]

with sync_playwright() as p:
    browser = p.chromium.launch(args=["--no-sandbox", "--use-gl=swiftshader"])
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    out = {}
    for entry in entries:
        url = f"http://127.0.0.1:8931/{entry}/"
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            page.goto(url, wait_until="load", timeout=10000)
            page.wait_for_timeout(800)
            res = page.evaluate("""() => {
              const bar = document.querySelector('[data-sketch-gallery]');
              if (!bar) return {bar: 'MISSING'};
              const canvases = [...document.querySelectorAll('canvas')].filter(c => {
                const r = c.getBoundingClientRect();
                return r.width > 300 && r.height > 100;
              }).map(c => {
                const r = c.getBoundingClientRect();
                return {cssH: Math.round(r.height), attrH: c.height, squashed: Math.abs(Math.round(r.height) - c.height) > 2};
              });
              return {
                squashed: canvases.filter(c => c.squashed),
                overflow: document.documentElement.scrollHeight - window.innerHeight
              };
            }""")
            if errors:
                res["errors"] = errors[:1]
            out[entry] = res
        except Exception as e:
            out[entry] = {"load_error": str(e)[:60]}
    problems = {k: v for k, v in out.items() if v.get('squashed') or v.get('errors') or v.get('bar') == 'MISSING' or (isinstance(v.get('overflow'), int) and v['overflow'] > 60)}
    print(json.dumps(problems, indent=1))
    print("---all overflow---")
    print(json.dumps({k: v.get('overflow') for k, v in out.items()}))
    browser.close()