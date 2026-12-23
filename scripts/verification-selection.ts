import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { applicationDomainEntries } from "./boundaries";
import { type Domain, domains, ownedPaths, verificationPaths } from "./domains";
import { isParkedCheckout } from "./verification-inputs";

export function parseSelection(raw: string[], legacy = false) {
	const args = raw.filter((arg) => arg !== "--");
	const selected: Domain[] = [];
	let all = false;
	let sub: string | undefined;
	function add(value: string | undefined) {
		if (!value || !Object.hasOwn(domains, value))
			throw new Error(`Unknown domain: ${value ?? "(missing)"}`);
		if (!selected.includes(value as Domain)) selected.push(value as Domain);
	}
	if (legacy && args[0] && !args[0].startsWith("--")) {
		if (args.length > 2)
			throw new Error("Use repeated --domain for multiple domains");
		add(args[0]);
		sub = args[1];
		if (sub && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(sub))
			throw new Error("Invalid subdomain name");
	} else {
		for (let i = 0; i < args.length; i++) {
			if (args[i] === "--domain") add(args[++i]);
			else if (args[i] === "--all" && !legacy && !all) all = true;
			else throw new Error(`Unexpected argument: ${args[i]}`);
		}
	}
	if ((all && selected.length) || (!all && !selected.length))
		throw new Error("Use --all or one or more --domain <name>");
	return {
		all,
		selected: all ? (Object.keys(domains) as Domain[]) : selected,
		sub,
	};
}

export function sourceFiles(root: string, directory: string): string[] {
	let entries;
	try {
		entries = readdirSync(join(root, directory), { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
	return entries
		.flatMap((entry): string[] => {
			if (
				[
					"node_modules",
					".git",
					".serena",
					"dist",
					"dist-web",
					"data",
					"artifacts",
					".s11tnext",
					"verification-reports",
					"test-results",
					"playwright-report",
				].includes(entry.name)
			)
				return [];
			const path = directory ? `${directory}/${entry.name}` : entry.name;
			if (entry.isDirectory()) {
				if (isParkedCheckout(root, path)) return [];
				return sourceFiles(root, path);
			}
			return entry.isFile() ? [path] : [];
		})
		.sort();
}

/** Direct domain imports plus declared integration ownership for fixture-composed tests. */
export function integrationTestFiles(root: string, selected: Domain[]) {
	const wanted = new Set(selected);
	const declared = new Set<string>(
		selected.flatMap((domain) => {
			const info = domains[domain];
			return "integrationTests" in info ? [...info.integrationTests] : [];
		}),
	);
	// The host's application and the apps' applications (`apps/<app>/application`).
	const files = [
		...sourceFiles(root, "api/application"),
		...sourceFiles(root, "apps").filter((path) =>
			/^apps\/[a-z0-9-]+\/application\//.test(path),
		),
	].filter((path) => testPattern.test(path));
	const available = new Set(files);
	for (const path of declared)
		if (!available.has(path))
			throw new Error(`integration_test_missing:${path}`);
	return files.filter((path) => {
		if (declared.has(path)) return true;
		// An app's own application tests belong to its domain (they reach it as `../domain`).
		const app = /^apps\/([a-z0-9-]+)\/application\//.exec(path)?.[1];
		if (app && wanted.has(app as Domain)) return true;
		return applicationDomainEntries(
			path,
			readFileSync(join(root, path), "utf8"),
		).some((domain) => wanted.has(domain));
	});
}

export function selectionPaths(selected: Domain[], sub?: string) {
	return [
		...new Set(
			selected
				.flatMap(ownedPaths)
				.map((path) => (sub ? `${path}/subdomains/${sub}` : path)),
		),
	];
}

/** Paths governed by static checks for the selected domains, including explicit `applicationPaths` (G1). */
export function staticSelectionPaths(selected: Domain[]) {
	return [...new Set(selected.flatMap(verificationPaths))];
}

export const acceptanceFiles = [
	"drafts",
	"judge",
	"frozen",
	"tester-parser",
	"runner",
].map((name) => `tests/acceptance/nl/${name}.test.ts`);
export const testPattern = /\.(test|spec)\.[cm]?[jt]sx?$/;
export type TestRunner =
	"bun" | "web" | "client" | "design-system" | "backdrops";
export function runnerFor(path: string): TestRunner | undefined {
	if (
		/^(api\/|packages\/(coding-runner|dots-mcp)\/test\/)/.test(path) ||
		// An app's domain and application run on Bun like the host's.
		/^apps\/[a-z0-9-]+\/(domain|application)\//.test(path) ||
		// artifact-ui's own module tests (pure logic; the views install jsdom themselves).
		/^packages\/artifact-ui\/src\/.*\.test\.tsx?$/.test(path) ||
		(path.startsWith("scripts/") &&
			/\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) ||
		acceptanceFiles.includes(path)
	)
		return "bun";
	if (/^web\/src\/.*\.test\.tsx?$/.test(path)) return "web";
	// An app's screen code runs with a DOM like the Web's.
	if (/^apps\/[a-z0-9-]+\/(web|components)\/.*\.test\.tsx?$/.test(path))
		return "web";
	if (/^client\/.*\.test\.ts$/.test(path)) return "client";
	if (/^packages\/design-system\/src\/.*\.test\.tsx?$/.test(path))
		return "design-system";
	if (/^packages\/backdrops\/test\/.*\.test\.ts$/.test(path))
		return "backdrops";
}
export function groupTests(files: string[]) {
	const groups: Record<TestRunner, string[]> = {
		bun: [],
		web: [],
		client: [],
		"design-system": [],
		backdrops: [],
	};
	for (const path of [...new Set(files)].sort()) {
		const runner = runnerFor(path);
		if (!runner) throw new Error(`No non-browser test runner for ${path}`);
		groups[runner].push(path);
	}
	return groups;
}
/** What the screens' tests ask of `bun test`: a DOM, and a global object of its own for each file. */
const screenTests = [
	"--environment=jsdom",
	"--parallel",
	"--preload",
	"./web/src/domains/audio/test/speech-classifier.setup.ts",
];
export function testCommand(runner: TestRunner, files: string[]) {
	if (runner === "design-system" || runner === "backdrops")
		return [
			process.execPath,
			"run",
			"--cwd",
			`packages/${runner}`,
			"test",
			...files.map((path) => path.replace(`packages/${runner}/`, "./")),
		];
	return [
		process.execPath,
		"test",
		...(runner === "bun" ? [] : screenTests),
		...files.map((path) => `./${path}`),
	];
}
/** Runs each file with its own runner, one runner after another, and stops at the first that fails. */
export async function runTests(root: string, files: string[]) {
	const groups = groupTests(files);
	for (const runner of Object.keys(groups) as TestRunner[]) {
		if (!groups[runner].length) continue;
		const child = Bun.spawn(testCommand(runner, groups[runner]), {
			cwd: root,
			stdout: "inherit",
			stderr: "inherit",
		});
		const code = await child.exited;
		if (code !== 0) return code;
	}
	return 0;
}
