import { chromium } from "@playwright/test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const S = "/private/tmp/claude-660782498/s/661769818437/scratchpad/perf";
const repo = "/Users/y.noguchi/Code/eumenes";
const dir = process.argv[2]!; const theme = process.argv[3]!; const ctx = process.argv[4]!; const seconds = Number(process.argv[5] ?? 6); const base = process.argv[6] ?? "glb";
const browser = await chromium.launch({ headless: true, args: ["--mute-audio","--use-gl=angle","--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 3008), height: Number(process.env.H ?? 1692) }, deviceScaleFactor: 2 });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.addInitScript(readFileSync(join(S, "probe6.js"), "utf8"));
await page.route("http://127.0.0.1/**", (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/fixture.js" || path === "/fixture.css") return route.fulfill({ path: join(dir, "avatar-ribbons." + path.slice(1)) });
  if (path.startsWith("/assets/")) return route.fulfill({ path: join(repo, "web/src/domains/avatar/ai-lab", path) });
  if (/\.\w+$/.test(path)) return route.fulfill({ path: join(repo, "web/public", path) }).catch(() => route.fulfill({ status: 404 }));
  return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>' });
});
await page.goto("http://127.0.0.1/?" + base + "&ctx=" + ctx);
await page.locator(".avatar-background").waitFor();
await page.waitForTimeout(2500);
await page.evaluate((t) => window.ribbonScene({ theme: t as never }), theme);
await page.waitForTimeout(5000);
const r = await page.evaluate(async (sec) => {
  const g = (window as any).__prog; g.on = true; await new Promise((r) => setTimeout(r, sec * 1000)); g.on = false; await new Promise((r) => setTimeout(r, 500)); (window as any).__progPoll();
  const out: any[] = []; for (const s of g.ctxs.values()) { if (!s.frames) continue; const rows = Object.entries(s.by).map(([k, [ms, n]]: any) => [k, +(ms / s.frames).toFixed(2), +(n / s.frames).toFixed(1)]); rows.sort((a: any, b: any) => b[1] - a[1]); out.push({ frames: s.frames, total: +rows.reduce((a: number, r: any) => a + r[1], 0).toFixed(1), rows: rows.slice(0, 18) }); }
  return out;
}, seconds);
for (const c of r) { console.log("frames", c.frames, "sum ms/frame", c.total); for (const row of c.rows) console.log("  ", String(row[1]).padStart(7), String(row[2]).padStart(6), row[0]); }
await browser.close();
