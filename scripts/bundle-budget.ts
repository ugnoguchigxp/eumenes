import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * Ratchet for the browser's initial JavaScript, measured on the built dist-web:
 * the entry chunk (the module script in index.html) and every script the page
 * loads at startup (the entry and what it imports, down to the last), as gzip bytes.
 *   bun scripts/bundle-budget.ts            check against bundle-budget.json
 *   bun scripts/bundle-budget.ts --write    record the current values
 * Run `bun run build:web` first. A value may grow by at most TOLERANCE; a build
 * that shrinks beyond RATCHET_NOTICE asks for --write so the gain is kept.
 */
export const TOLERANCE = 0.02;
export const RATCHET_NOTICE = 0.05;
export type Budget = { entryGzip: number; initialGzip: number };
export type Measure = Budget & { files: Record<string, number> };

const root = resolve(import.meta.dir, "..");
const dist = join(root, "dist-web");
const budgetPath = join(root, "scripts/bundle-budget.json");

/** The script that index.html loads, as a dist-relative path. */
export function entryScript(html: string): string {
	const entries = [...html.matchAll(/<script\b[^>]*>/g)]
		.filter((m) => m[0].includes('type="module"'))
		.map((m) => /src="\/?([^"]+)"/.exec(m[0])?.[1])
		.filter((src): src is string => !!src);
	const entry = entries[0];
	if (!entry || entries.length !== 1)
		throw new Error("index.html must load exactly one module entry script");
	return entry;
}

/** The scripts that a built one imports, without those it asks for later with `import()`. */
export function importedScripts(source: string): string[] {
	return [
		...new Set(
			[...source.matchAll(/(?:\bfrom|\bimport)\s*"\/([^"]+\.js)"/g)].map(
				(m) => m[1]!,
			),
		),
	];
}

export function measure(distDir = dist): Measure {
	const indexPath = join(distDir, "index.html");
	if (!existsSync(indexPath))
		throw new Error("dist-web/index.html is missing: run `bun run build:web`");
	const entry = entryScript(readFileSync(indexPath, "utf8"));
	const files: Record<string, number> = {};
	const waiting = [entry];
	for (let file = waiting.pop(); file; file = waiting.pop()) {
		if (file in files) continue;
		const bytes = readFileSync(join(distDir, file));
		files[file] = gzipSync(bytes, { level: 9 }).length;
		waiting.push(...importedScripts(bytes.toString("utf8")));
	}
	return {
		entryGzip: files[entry]!,
		initialGzip: Object.values(files).reduce((a, b) => a + b, 0),
		files,
	};
}

export type Verdict = { failures: string[]; notices: string[] };
export function formatTopChunks(
	files: Record<string, number>,
	limit = 5,
): string[] {
	return Object.entries(files)
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, limit)
		.map(([file, bytes]) => `  ${bytes} B  ${file}`);
}
export function compare(current: Budget, baseline: Budget): Verdict {
	const failures: string[] = [];
	const notices: string[] = [];
	for (const key of ["entryGzip", "initialGzip"] as const) {
		const limit = Math.floor(baseline[key] * (1 + TOLERANCE));
		if (current[key] > limit)
			failures.push(
				`${key}: ${current[key]} B exceeds the recorded ${baseline[key]} B (limit ${limit} B)`,
			);
		else if (current[key] < baseline[key] * (1 - RATCHET_NOTICE))
			notices.push(
				`${key}: ${current[key]} B is well below the recorded ${baseline[key]} B; run \`bun scripts/bundle-budget.ts --write\` to ratchet`,
			);
	}
	return { failures, notices };
}

if (import.meta.main) {
	const current = measure();
	const { files: _files, ...values } = current;
	if (process.argv.includes("--write")) {
		writeFileSync(budgetPath, JSON.stringify(values, null, "\t") + "\n");
		console.log(
			`bundle-budget: recorded entry ${values.entryGzip} B, initial ${values.initialGzip} B (gzip)`,
		);
	} else {
		if (!existsSync(budgetPath)) {
			console.error("bundle-budget: no baseline; run with --write");
			process.exit(1);
		}
		const baseline = JSON.parse(readFileSync(budgetPath, "utf8")) as Budget;
		const { failures, notices } = compare(values, baseline);
		for (const note of notices) console.log(`bundle-budget: ${note}`);
		if (failures.length) {
			for (const failure of failures)
				console.error(`bundle-budget: ${failure}`);
			const top = formatTopChunks(current.files, 5);
			if (top.length) {
				console.error("bundle-budget: top initial chunks (gzip):");
				for (const line of top) console.error(line);
			}
			process.exit(1);
		}
		console.log(
			`bundle-budget: ok, entry ${values.entryGzip} B, initial ${values.initialGzip} B (gzip)`,
		);
	}
}
