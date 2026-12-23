import { defineConfig } from "@playwright/test";
import { useTestTemp } from "./scripts/test-temp";
import { launchArgs } from "./tests/browser/launch-args";

// The workers load this file too; they use the folder of the run that started them.
process.on("exit", useTestTemp());

export default defineConfig({
	testDir: "tests/browser",
	// Most tests start a backend of their own, which takes long while other work keeps the machine busy.
	timeout: 90000,
	// Each spec file owns heavy backend and Web processes; run one at a time.
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	reporter: [
		["list"],
		["html", { open: "never" }],
		["json", { outputFile: "test-results/playwright.json" }],
	],
	// Deferred WebGL and fixture requests can take longer than the 5s default.
	expect: { timeout: 20000 },
	use: {
		browserName: "chromium",
		headless: true,
		launchOptions: { args: launchArgs },
	},
});
