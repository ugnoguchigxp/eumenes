import { chromium } from "@playwright/test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const S = "/private/tmp/claude-660782498/s/661769818437/scratchpad/perf";
const repo = "/Users/y.noguchi/Code/eumenes";
const dirs = process.argv[2]!.split(","); const theme = process.argv[3]!; const ctx = process.argv[4]!; const variants: Record<string,string> = JSON.parse(process.argv[5] ?? '{"base":""}'); const reps = Number(process.argv[6] ?? 2); const list = process.env.LIST === "1";
const browser = await chromium.launch({ headless: true, args: ["--mute-audio","--use-gl=angle","--use-angle=metal"] });
const res: Record<string, number[]> = {};
for (let rep = 0; rep < reps; rep++) for (const [label0, skip] of Object.entries(variants)) for (const dir of dirs) { const label = label0 + ":" + dir.split("/").pop();
  const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 3008), height: Number(process.env.H ?? 1692) }, deviceScaleFactor: Number(process.env.DPR ?? 2) });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  await page.addInitScript(readFileSync(join(S, "probe7.js"), "utf8"));
  await page.route("http://127.0.0.1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/fixture.js" || path === "/fixture.css") return route.fulfill({ path: join(dir, "avatar-ribbons." + path.slice(1)) });
    if (path.startsWith("/assets/")) return route.fulfill({ path: join(repo, "web/src/domains/avatar/ai-lab", path) });
    if (/\.\w+$/.test(path)) return route.fulfill({ path: join(repo, "web/public", path) }).catch(() => route.fulfill({ status: 404 }));
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>' });
  });
  await page.goto("http://127.0.0.1/?" + (process.env.BASE ?? "") + "&ctx=" + ctx + "&skip=" + encodeURIComponent(skip));
  await page.locator(".avatar-background").waitFor();
  await page.waitForTimeout(2000);
  await page.evaluate((t) => window.ribbonScene({ theme: t as never }), theme);
  await page.waitForTimeout(5000);
  const r = await page.evaluate(async () => {
    const g = (window as any).__p; for (const s of g.ctxs.values()) { s.gpu = []; s.progs = {}; s.frames = 0; }
    g.on = true; await new Promise((r) => setTimeout(r, 4000)); g.on = false; await new Promise((r) => setTimeout(r, 400)); (window as any).__pPoll();
    for (const [gl, s] of g.ctxs) if ((gl.canvas.className || "model") === new URLSearchParams(location.search).get("ctx")) { const m = [...s.gpu].sort((a: number, b: number) => a - b); return { med: m[m.length >> 1], frames: s.frames, progs: Object.fromEntries(Object.entries(s.progs).map(([k, v]: any) => [k, +(v / s.frames).toFixed(1)])) }; }
  });
  (res[label] ??= []).push(+r!.med.toFixed(2));
  if (list && rep === 0) for (const [k, v] of Object.entries(r!.progs)) console.log(String(v).padStart(6), k);
  await page.close();
}
await browser.close();
for (const [k, v] of Object.entries(res)) console.log(k.padEnd(16), "min", Math.min(...v), "all", v.join(" "));
