import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function build(outDir: string, args: string[]) {
	execFileSync("bun", ["scripts/web-build.ts", "--out", outDir, ...args], {
		stdio: ["ignore", "ignore", "inherit"],
	});
}

/**
 * Builds a test's own small screen the way the app is built. Returns its folder, which the caller removes:
 * fixture.js, fixture.css and the files both name under /assets.
 */
export function buildScreen(entry: string, { development = false } = {}) {
	const directory = mkdtempSync(join(tmpdir(), "eumenes-screen-"));
	build(directory, [
		"--entry",
		entry,
		...(development ? ["--development"] : []),
	]);
	return directory;
}

/** The app itself, built once for all the files of a test run. Returns its folder. */
export async function builtApp() {
	if (!process.env.EUMENES_TEST_CACHE) {
		// A script on its own: nothing removes the temporary folder after it, or says how old a build in it is.
		const directory = mkdtempSync(join(tmpdir(), "eumenes-app-"));
		process.once("exit", () =>
			rmSync(directory, { recursive: true, force: true }),
		);
		build(directory, ["--development"]);
		return directory;
	}
	const directory = join(tmpdir(), "app");
	const outcome = `${directory}.outcome`;
	let first = true;
	try {
		mkdirSync(`${directory}.started`);
	} catch {
		first = false;
	}
	if (first)
		try {
			build(directory, ["--development"]);
			writeFileSync(outcome, "");
		} catch (error) {
			writeFileSync(outcome, String(error));
		}
	for (let waited = 0; !existsSync(outcome); waited += 100) {
		if (waited > 90_000) throw new Error("The app's build did not end");
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	const failure = readFileSync(outcome, "utf8");
	if (failure) throw new Error(failure);
	return directory;
}
