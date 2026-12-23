import { resolve } from "node:path";
import {
	acceptanceFiles,
	runnerFor,
	sourceFiles,
	testPattern,
} from "./verification-selection";

export function testInventory(root: string) {
	const files = sourceFiles(root, "").filter(
		(path) => !path.startsWith("spec/verification/"),
	);
	const tests = files.filter((path) => testPattern.test(path));
	const excluded = tests
		.filter((path) => !runnerFor(path))
		.map((path) => ({
			path,
			reason:
				path.startsWith("tests/browser/") ||
				path.startsWith("packages/backdrops/browser/") ||
				path === "tests/acceptance/nl/driver.test.ts"
					? "Browser test: excluded from verify:all by AGENTS.md; run with an explicit file"
					: undefined,
		}));
	const unknown = excluded.filter((item) => !item.reason);
	if (unknown.length)
		throw new Error(
			`Tests without execution route or exclusion: ${unknown.map((item) => item.path).join(", ")}`,
		);
	for (const path of acceptanceFiles)
		if (!tests.includes(path))
			throw new Error(`Missing acceptance test: ${path}`);
	return {
		schemaVersion: 1,
		fileCount: tests.length,
		filePattern: testPattern.source,
		projects: [
			{
				runner: "bun",
				project: "backend-and-scripts",
				config: "scripts/verify.ts",
				files: tests.filter((p) => runnerFor(p) === "bun"),
				route: "verify:all",
			},
			{
				runner: "bun",
				project: "web-and-client",
				config: "scripts/verification-selection.ts",
				files: tests.filter((p) =>
					["web", "client"].includes(runnerFor(p) ?? ""),
				),
				route: "verify:all",
			},
			{
				runner: "bun",
				project: "unit",
				config: "packages/design-system/package.json",
				files: tests.filter((p) => runnerFor(p) === "design-system"),
				route: "verify:all; test:domain for owned components",
			},
			{
				runner: "bun",
				project: "backdrops",
				config: "packages/backdrops/package.json",
				files: tests.filter((p) => runnerFor(p) === "backdrops"),
				route: "verify:all; verify --domain backdrops",
			},
			{
				runner: "playwright",
				project: "backdrops-browser",
				config: "packages/backdrops/playwright.config.ts",
				files: tests.filter((p) => p.startsWith("packages/backdrops/browser/")),
				route:
					"bun run --cwd packages/backdrops test:browser browser/<explicit-file>",
			},
			{
				runner: "playwright",
				project: "browser",
				config: "playwright.config.ts",
				files: tests.filter((p) => p.startsWith("tests/browser/")),
				route: "bun x playwright test <explicit-file>",
			},
			{
				runner: "bun",
				project: "acceptance-driver",
				files: ["tests/acceptance/nl/driver.test.ts"],
				route:
					"bun test tests/acceptance/nl/driver.test.ts (requires Chromium)",
			},
			{
				runner: "node",
				project: "oauth-trial",
				config: "scripts/dots-oauth/package.json",
				files: ["scripts/dots-oauth/provider.test.mjs"],
				route:
					"Also covered by Bun in verify:all; standalone package command: node --test scripts/dots-oauth/provider.test.mjs",
			},
		],
		excludedFromVerifyAll: excluded,
	};
}
if (import.meta.main)
	console.log(
		JSON.stringify(testInventory(resolve(import.meta.dir, "..")), null, 2),
	);
