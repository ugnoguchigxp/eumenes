import { chromium } from "@playwright/test";
import { join } from "node:path";
const repo = "/Users/y.noguchi/Code/eumenes";
const dir = process.argv[2]!; const theme = process.argv[3]!; const base = process.env.BASE ?? "glb";
const browser = await chromium.launch({ headless: true, args: ["--mute-audio","--use-gl=angle","--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
await page.route("http://127.0.0.1/**", (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path === "/fixture.js" || path === "/fixture.css" || path === "/fixture.js.map") return route.fulfill({ path: join(dir, "avatar-ribbons." + path.slice(1)) }).catch(() => route.fulfill({ status: 404 }));
  if (path.startsWith("/assets/")) return route.fulfill({ path: join(repo, "web/src/domains/avatar/ai-lab", path) });
  if (/\.\w+$/.test(path)) return route.fulfill({ path: join(repo, "web/public", path) }).catch(() => route.fulfill({ status: 404 }));
  return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<link rel="stylesheet" href="/fixture.css"><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div><script type="module" src="/fixture.js"></script></body>' });
});
await page.goto("http://127.0.0.1/?" + base);
await page.locator(".avatar-background").waitFor();
await page.waitForTimeout(2000);
await page.evaluate((t) => window.ribbonScene({ theme: t as never }), theme);
await page.waitForTimeout(6000);
const cdp = await page.context().newCDPSession(page);
await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
await cdp.send("Profiler.start"); await page.waitForTimeout(8000);
const { profile } = await cdp.send("Profiler.stop") as any;
await browser.close();
const byId = new Map(profile.nodes.map((n: any) => [n.id, n]));
const self = new Map<number, number>(); const dt = profile.timeDeltas;
profile.samples.forEach((id: number, i: number) => self.set(id, (self.get(id) ?? 0) + (dt[i] ?? 0)));
const total = (profile.endTime - profile.startTime) / 1000;
const agg = new Map<string, number>();
for (const [id, us] of self) { const n: any = byId.get(id); const cf = n.callFrame; const k = `${cf.functionName || "(anon)"} ${cf.url.split("/").pop()}:${cf.lineNumber}`; agg.set(k, (agg.get(k) ?? 0) + us); }
// inclusive time per function name
const parent = new Map<number, number>(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const incl = new Map<string, number>();
for (const [id, us] of self) { const seen = new Set<string>(); let cur: number | undefined = id; while (cur !== undefined) { const n: any = byId.get(cur); const cf = n.callFrame; const k = `${cf.functionName || "(anon)"}:${cf.lineNumber}`; if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + us); } cur = parent.get(cur); } }
console.log("profile ms", total.toFixed(0));
console.log("--- self (ms per second)");
for (const [k, us] of [...agg].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log((us / 1000 / (total / 1000)).toFixed(1).padStart(7), k);
console.log("--- inclusive (ms per second)");
for (const [k, us] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log((us / 1000 / (total / 1000)).toFixed(1).padStart(7), k);
