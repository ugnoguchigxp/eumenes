import { resolve } from "node:path";
import {
	integrationTestFiles,
	parseSelection,
	runTests,
	selectionPaths,
	sourceFiles,
	testPattern,
} from "./verification-selection";

const root = resolve(import.meta.dir, "..");
try {
	const { selected, sub } = parseSelection(process.argv.slice(2), true);
	const tests = [
		...selectionPaths(selected, sub)
			.flatMap((path) => sourceFiles(root, path))
			.filter((path) => testPattern.test(path)),
		...integrationTestFiles(root, selected),
	];
	if (!tests.length) {
		console.error(
			`No tests selected for ${selected.join(",")}${sub ? `/${sub}` : ""}`,
		);
		process.exit(3);
	}
	process.exitCode = await runTests(root, tests);
} catch (error) {
	console.error(String(error));
	process.exitCode = 2;
}
