import { relative, resolve } from "node:path";
import {
	runnerFor,
	runTests,
	sourceFiles,
	testPattern,
} from "./verification-selection";

/** Runs the tests at the given files and folders, whatever their runner: `bun run test:files web/src/domains/browser`. */
const root = resolve(import.meta.dir, "..");
const wanted = process.argv
	.slice(2)
	.map((path) => relative(root, resolve(root, path)));
const tests = sourceFiles(root, "").filter(
	(file) =>
		testPattern.test(file) &&
		runnerFor(file) &&
		wanted.some((path) => file === path || file.startsWith(`${path}/`)),
);
if (tests.length) process.exitCode = await runTests(root, tests);
else {
	console.error(
		wanted.length
			? `No tests under ${wanted.join(", ")} (browser tests run with playwright)`
			: "Usage: bun run test:files <file or folder>...",
	);
	process.exitCode = 3;
}
