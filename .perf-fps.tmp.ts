import { chromium } from "@playwright/test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const S = "/private/tmp/claude-660782498/s/661769818437/scratchpad/perf";
const repo = "/Users/y.noguchi/Code/eumenes";
const dir = process.argv[2]!; const themes = process.argv[3]!.split(","); const seconds = Number(process.argv[4] ?? 20); const base = process.argv[5] ?? "glb";
const browser = await chromium.launch({ headless: true, args: ["--mute-audio","--use-gl=angle","--use-angle=metal"] });
for (const theme of themes) {
  const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 1280), height: Number(process.env.H ?? 800) }, deviceScaleFactor: Number(process.env.DPR ?? 2) });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.addInitScript(readFileSync(join(S, "probe5.js"), "utf8"));
  await page.route("http://127.0.0.1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/fixture.js" || path === "/fixture.css") return route.fulfill({ path: join(dir, "avatar-ribbons." + path.slice(1)) });
    if (path.startsWith("/assets/")) return route.fulfill({ path: join(repo, "web/src/domains/avatar/ai-lab", path) });
    if (/\.\w+$/.test(path)) return route.fulfill({ path: join(repo, "web/public", path) }).catch(() => route.fulfill({ status: 404 }));
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>' });
  });
  await page.goto("http://127.0.0.1/?" + base);
  await page.locator(".avatar-background").waitFor();
  await page.waitForTimeout(2500);
  await page.evaluate((t) => window.ribbonScene({ theme: t as never }), theme);
  await page.waitForTimeout(5000);
  const r = await page.evaluate(async (sec) => {
    const g = (window as any).__gpu; for (const s of g.info.values()) { s.gpu = []; s.drawn = []; } g.frames = [];
    g.on = true; await new Promise((r) => setTimeout(r, sec * 1000)); g.on = false; await new Promise((r) => setTimeout(r, 300)); (window as any).__gpuPoll();
    const q = (a: number[], p: number) => { const b = [...a].sort((x, y) => x - y); return +(b[Math.min(b.length - 1, Math.floor(b.length * p))] ?? 0).toFixed(1); };
    const out: any = {};
    const cpu = g.frames.map((f: any) => f[1]);
    out.raf = { n: g.frames.length / sec, cpu50: q(cpu, .5), cpu95: q(cpu, .95), cpuMax: q(cpu, 1) };
    for (const s of g.info.values()) { if (!s.drawn.length) continue; const gaps = s.drawn.slice(1).map((t: number, i: number) => t - s.drawn[i]);
      out[s.name] = { fps: +(s.drawn.length / sec).toFixed(1), gpu50: q(s.gpu, .5), gpu95: q(s.gpu, .95), gap95: q(gaps, .95), gapMax: q(gaps, 1), over60: gaps.filter((x: number) => x > 60).length }; }
    return out;
  }, seconds);
  console.log(theme.padEnd(11), JSON.stringify(r));
  await page.close();
}
await browser.close();
