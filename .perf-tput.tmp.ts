import { chromium } from "@playwright/test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const repo = "/Users/y.noguchi/Code/eumenes";
const dirs = process.argv[2]!.split(","); const themes = process.argv[3]!.split(","); const reps = Number(process.argv[4] ?? 3); const base = process.env.BASE ?? "glb";
const browser = await chromium.launch({ headless: true, args: ["--mute-audio","--use-gl=angle","--use-angle=metal","--disable-gpu-vsync","--disable-frame-rate-limit"] });
const res: Record<string, number[]> = {}; const cpuRes: Record<string, number[]> = {};
const variants: Record<string,string> = JSON.parse(process.env.VARIANTS ?? '{"base":""}');
for (let rep = 0; rep < reps; rep++) for (const theme of themes) for (const dir of dirs) for (const [vlabel, skip] of Object.entries(variants)) {
  const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 2560), height: Number(process.env.H ?? 1440) }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  if (process.env.CTX) await page.addInitScript(readFileSync("/private/tmp/claude-660782498/s/661769818437/scratchpad/perf/probe7.js", "utf8"));
  await page.route("http://127.0.0.1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/fixture.js" || path === "/fixture.css") return route.fulfill({ path: join(dir, "avatar-ribbons." + path.slice(1)) });
    if (path.startsWith("/assets/")) return route.fulfill({ path: join(repo, "web/src/domains/avatar/ai-lab", path) });
    if (/\.\w+$/.test(path)) return route.fulfill({ path: join(repo, "web/public", path) }).catch(() => route.fulfill({ status: 404 }));
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>' });
  });
  await page.goto("http://127.0.0.1/?" + base + "&ctx=" + (process.env.CTX ?? "") + "&skip=" + encodeURIComponent(skip));
  await page.locator(".avatar-background").waitFor();
  await page.waitForTimeout(2000);
  await page.evaluate((t) => window.ribbonScene({ theme: t as never }), theme);
  await page.waitForTimeout(5000);
  const [fps, cpu] = await page.evaluate(() => new Promise<[number, number]>((res) => { let n = 0; let busy = 0; const raf = window.requestAnimationFrame; const t0 = performance.now(); const orig = (window as any).__origRaf; const f = (t: number) => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else res([n / ((t - t0) / 1000), busy / n]); }; const po = new PerformanceObserver(() => {}); (window as any).__busy = () => busy; const wrap = window.requestAnimationFrame; window.requestAnimationFrame = (cb: FrameRequestCallback) => wrap((t) => { const a = performance.now(); cb(t); busy += performance.now() - a; }); requestAnimationFrame(f); }));
  (res[theme + ":" + dir.split("/").pop() + ":" + vlabel] ??= []).push(+fps.toFixed(1)); (cpuRes[theme + ":" + dir.split("/").pop() + ":" + vlabel] ??= []).push(+cpu.toFixed(1));
  await page.close();
}
await browser.close();
for (const [k, v] of Object.entries(res)) { const s = [...v].sort((a, b) => a - b); console.log(k.padEnd(22), "median", s[s.length >> 1], "max", s[s.length - 1], "ms@max", (1000 / s[s.length - 1]).toFixed(1), "all", v.join(" "), "cpu/frame", cpuRes[k]!.join(" ")); }
