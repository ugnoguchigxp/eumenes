/**
 * Writes the page to try corrosion on, one file that needs no server, and says where it is:
 *
 *   bun tests/browser/avatar-corrosion-page.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const built = await Bun.build({
	entrypoints: ["tests/browser/avatar-corrosion.fixture.ts"],
	target: "browser",
	format: "iife",
	minify: true,
});
if (!built.success) throw new Error(built.logs.join("\n"));
const script = (await built.outputs[0]!.text()).replaceAll(
	"</script",
	"<\\/script",
);
const file = resolve("verification-reports/avatar-corrosion.html");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(
	file,
	`<!doctype html><html lang="ja" data-panel="on"><meta charset="utf-8"><title>錆とフジツボの見本</title><body><script>${script}</script></body></html>`,
);
console.log(file);
