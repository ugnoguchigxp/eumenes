import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Includes the edit, SSE, both file transfers and the first render on both screens.
export async function measureScreens(
	studio: string,
	wb: Page,
	page: Page,
	base: number,
) {
	const rendered = async (revision: number) =>
		Promise.all([
			page.waitForFunction(
				(n) =>
					document.querySelector(".wb-model")?.getAttribute("data-rendered") ===
					String(n),
				revision,
			),
			wb.waitForFunction(
				(n) => document.querySelector("canvas")?.dataset.revision === String(n),
				revision,
			),
		]);
	async function edit(change: unknown) {
		const result = await wb.request.post(`${studio}/api/edit`, {
			data: { baseRevision: base, actor: "web", change },
		});
		expect(result.ok()).toBe(true);
		expect((await result.json()).revision).toBe(++base);
		await rendered(base);
	}
	for (const [model, field, a, b] of [
		["plate", "bore", 4, 5],
		["tray", "wall", 3, 4],
		["stand", "angle", 15, 18],
	] as const) {
		const source = readFileSync(
			`../web-blender/examples/${model}.forma`,
			"utf8",
		);
		await edit({ type: "replace", source });
		const ms = [];
		for (let i = 0; i < 30; i++) {
			const start = performance.now();
			await edit({ type: "params", values: { [field]: i % 2 ? a : b } });
			ms.push(Math.round(performance.now() - start));
		}
		ms.sort((a, b) => a - b);
		const p95 = ms[28]!;
		console.log({
			model,
			samples: ms.length,
			median: (ms[14]! + ms[15]!) / 2,
			p95,
			max: ms[29],
		});
		expect.soft(p95).toBeLessThanOrEqual(1000);
	}
}
