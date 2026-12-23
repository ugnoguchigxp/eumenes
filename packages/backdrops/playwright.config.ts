import { defineConfig } from "@playwright/test";
export default defineConfig({
	testDir: "browser",
	timeout: 30000,
	// Each file draws on the graphics card for minutes: one at a time.
	workers: 1,
	reporter: [["list"]],
	expect: { timeout: 20000 },
	use: { browserName: "chromium", headless: true },
});
