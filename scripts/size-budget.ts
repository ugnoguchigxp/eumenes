import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import ts from "@typescript/typescript6";

/**
 * Ratchet for file and function size, plus a separate test file ratchet
 * (TEST_FILE_LIMIT). Entries over the threshold are recorded in
 * size-budget.json; the check fails only when one grows or a new one appears.
 *   bun scripts/size-budget.ts [paths...]   check (optionally limited to paths)
 *   bun scripts/size-budget.ts --write      record the current values
 */
export const FILE_LIMIT = 800;
export const FUNCTION_LIMIT = 300;
export const TEST_FILE_LIMIT = 1000;
export const RATCHET_RATIO = 0.1;
export const RATCHET_LINES = 30;
export type Budget = {
	files: Record<string, number>;
	functions: Record<string, number>;
	testFiles: Record<string, number>;
};
export type RatchetResult = {
	next: Budget;
	reduced: string[];
	removed: string[];
	blocked: string[];
};

const root = resolve(import.meta.dir, "..");
const budgetPath = join(root, "scripts/size-budget.json");
const skipped = new Set(["node_modules", "dist-web", ".git"]);
const isTest = (path: string) =>
	/\.(test|spec|fixture)\.[tj]sx?$/.test(path) ||
	path.split("/").includes("test");

function walk(path: string): string[] {
	try {
		return readdirSync(path).flatMap((name) => {
			if (skipped.has(name)) return [];
			const file = join(path, name);
			return statSync(file).isDirectory() ? walk(file) : [file];
		});
	} catch {
		return [];
	}
}
/** Non-test .ts/.tsx under api, apps, web/src, client, cli and packages/*\/src. */
export function sourceFiles(): string[] {
	const dirs = ["api", "apps", "web/src", "client", "cli"];
	for (const name of readdirSync(join(root, "packages")))
		dirs.push(`packages/${name}/src`);
	return dirs
		.flatMap((dir) => walk(join(root, dir)))
		.map((file) => relative(root, file).split(sep).join("/"))
		.filter((file) => /\.tsx?$/.test(file) && !isTest(file))
		.sort();
}

/** Test, spec and fixture .ts/.tsx under every tracked source root. */
export function testSourceFiles(): string[] {
	const dirs = [
		"api",
		"apps",
		"web",
		"client",
		"cli",
		"scripts",
		"tests",
		"packages",
	];
	return dirs
		.flatMap((dir) => walk(join(root, dir)))
		.map((file) => relative(root, file).split(sep).join("/"))
		.filter((file) => /\.tsx?$/.test(file) && isTest(file))
		.sort();
}

function propertyName(name: ts.Node | undefined): string | null {
	if (!name) return null;
	return ts.isIdentifier(name) ||
		ts.isStringLiteral(name) ||
		ts.isPrivateIdentifier(name)
		? name.text
		: null;
}
/** A function's own name, else the variable/property that holds it. */
function ownName(node: ts.Node): string | null {
	if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) {
		const own = propertyName(node.name);
		if (own) return own;
	}
	let parent = node.parent;
	while (
		parent &&
		(ts.isParenthesizedExpression(parent) ||
			ts.isAsExpression(parent) ||
			ts.isSatisfiesExpression(parent) ||
			ts.isNonNullExpression(parent))
	)
		parent = parent.parent;
	if (!parent) return null;
	if (ts.isVariableDeclaration(parent)) return propertyName(parent.name);
	if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent))
		return propertyName(parent.name);
	if (
		ts.isBinaryExpression(parent) &&
		ts.isPropertyAccessExpression(parent.left)
	)
		return parent.left.name.text;
	return null;
}
const isFunction = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
	ts.isFunctionDeclaration(node) ||
	ts.isFunctionExpression(node) ||
	ts.isArrowFunction(node);

/** Measures one file; function ids are `<outer>.<inner>` chains, not line numbers. */
export function measure(
	path: string,
	text: string,
): { lines: number; functions: Record<string, number> } {
	const lines = text.endsWith("\n")
		? text.split("\n").length - 1
		: text.split("\n").length;
	const tree = ts.createSourceFile(
		path,
		text,
		ts.ScriptTarget.Latest,
		true,
		path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	);
	const functions: Record<string, number> = {};
	const visit = (node: ts.Node, chain: string[]) => {
		let next = chain;
		if (isFunction(node)) {
			const name = ownName(node) ?? "<anonymous>";
			next = [...chain, name];
			const start = tree.getLineAndCharacterOfPosition(
				node.getStart(tree),
			).line;
			const end = tree.getLineAndCharacterOfPosition(node.getEnd()).line;
			let key = next.join(".");
			for (let n = 2; key in functions; n++) key = `${next.join(".")}~${n}`;
			functions[key] = end - start + 1;
		}
		ts.forEachChild(node, (child) => visit(child, next));
	};
	visit(tree, []);
	return { lines, functions };
}

/** Test files currently over TEST_FILE_LIMIT lines. */
export function measureTests(
	paths: string[] = testSourceFiles(),
): Record<string, number> {
	const over: Record<string, number> = {};
	for (const path of paths) {
		const text = readFileSync(join(root, path), "utf8");
		const lines = text.endsWith("\n")
			? text.split("\n").length - 1
			: text.split("\n").length;
		if (lines > TEST_FILE_LIMIT) over[path] = lines;
	}
	return over;
}

/** Everything currently over its threshold. */
export function measureAll(
	paths: string[] = sourceFiles(),
	testPaths: string[] = testSourceFiles(),
): Budget {
	const budget: Budget = {
		files: {},
		functions: {},
		testFiles: measureTests(testPaths),
	};
	for (const path of paths) {
		const text = readFileSync(join(root, path), "utf8");
		const lines = text.endsWith("\n")
			? text.split("\n").length - 1
			: text.split("\n").length;
		// A file at or below FUNCTION_LIMIT cannot exceed FILE_LIMIT or hold any function over FUNCTION_LIMIT.
		if (lines <= FUNCTION_LIMIT) continue;
		const { functions } = measure(path, text);
		if (lines > FILE_LIMIT) budget.files[path] = lines;
		for (const [name, size] of Object.entries(functions))
			if (size > FUNCTION_LIMIT) budget.functions[`${path}#${name}`] = size;
	}
	return budget;
}

/** Violations: over-threshold entries that are new or larger than recorded. */
export function compare(current: Budget, recorded: Budget): string[] {
	const errors: string[] = [];
	const labels = {
		files: "file",
		functions: "function",
		testFiles: "test file",
	};
	const limits = {
		files: FILE_LIMIT,
		functions: FUNCTION_LIMIT,
		testFiles: TEST_FILE_LIMIT,
	};
	for (const kind of ["files", "functions", "testFiles"] as const) {
		const limit = limits[kind];
		for (const [name, size] of Object.entries(current[kind])) {
			const before = recorded[kind][name];
			if (before === undefined)
				errors.push(
					`size-budget: new ${labels[kind]} over ${limit} lines: ${name} (${size})`,
				);
			else if (size > before)
				errors.push(
					`size-budget: ${name} grew ${before} -> ${size} (limit ${limit})`,
				);
		}
	}
	return errors;
}

/**
 * Downward-only ratchet update: keeps only shrinkage, resolution below limit, and
 * removal of deleted entries. New over-limit entries and growth are never recorded.
 */
export function ratchetBudget(
	current: Budget,
	recorded: Budget,
): RatchetResult {
	const next: Budget = { files: {}, functions: {}, testFiles: {} };
	const reduced: string[] = [];
	const removed: string[] = [];
	for (const kind of ["files", "functions", "testFiles"] as const) {
		for (const [name, before] of Object.entries(recorded[kind])) {
			const now = current[kind][name];
			if (now === undefined) {
				removed.push(`${name} (was ${before})`);
			} else if (now < before) {
				next[kind][name] = now;
				reduced.push(`${name}: ${before} -> ${now}`);
			} else {
				next[kind][name] = before;
			}
		}
	}
	return { next, reduced, removed, blocked: compare(current, recorded) };
}

/** Notices for recorded entries that shrank meaningfully or are now resolved/deleted. */
export function notices(current: Budget, recorded: Budget): string[] {
	const out: string[] = [];
	for (const kind of ["files", "functions", "testFiles"] as const) {
		for (const [name, before] of Object.entries(recorded[kind])) {
			const now = current[kind][name];
			if (now === undefined) {
				out.push(
					`size-budget-notice: resolved or deleted entry ${name} (was ${before}); run \`bun scripts/size-budget.ts --write\` to ratchet`,
				);
			} else if (
				before - now >= RATCHET_LINES ||
				(before > 0 && (before - now) / before >= RATCHET_RATIO)
			) {
				out.push(
					`size-budget-notice: ${name} shrank ${before} -> ${now}; run \`bun scripts/size-budget.ts --write\` to ratchet`,
				);
			}
		}
	}
	return out;
}

function readBudget(): Budget {
	try {
		const parsed = JSON.parse(
			readFileSync(budgetPath, "utf8"),
		) as Partial<Budget>;
		return {
			files: parsed.files ?? {},
			functions: parsed.functions ?? {},
			testFiles: parsed.testFiles ?? {},
		};
	} catch {
		return { files: {}, functions: {}, testFiles: {} };
	}
}
const sorted = (record: Record<string, number>) =>
	Object.fromEntries(
		Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
	);

if (import.meta.main) {
	const args = process.argv.slice(2).filter((arg) => arg !== "--");
	if (args.includes("--write")) {
		const recorded = readBudget();
		const current = measureAll();
		const result = ratchetBudget(current, recorded);
		writeFileSync(
			budgetPath,
			`${JSON.stringify(
				{
					files: sorted(result.next.files),
					functions: sorted(result.next.functions),
					testFiles: sorted(result.next.testFiles),
				},
				null,
				"\t",
			)}\n`,
		);
		console.log(
			`size-budget: ratcheted ${Object.keys(result.next.files).length} files, ${Object.keys(result.next.functions).length} functions, ${Object.keys(result.next.testFiles).length} test files (reduced ${result.reduced.length}, removed ${result.removed.length})`,
		);
		if (result.blocked.length) {
			console.error(
				`size-budget-notice: ${result.blocked.length} new or grown violation(s) were NOT recorded:\n${result.blocked.join("\n")}`,
			);
			process.exit(1);
		}
	} else {
		const scope = args.map((arg) => arg.replace(/\/+$/, ""));
		const paths = sourceFiles().filter(
			(file) =>
				scope.length === 0 ||
				scope.some((dir) => file === dir || file.startsWith(`${dir}/`)),
		);
		const testPaths = testSourceFiles().filter(
			(file) =>
				scope.length === 0 ||
				scope.some((dir) => file === dir || file.startsWith(`${dir}/`)),
		);
		const current = measureAll(paths, testPaths);
		const recorded = readBudget();
		const errors = compare(current, recorded);
		if (scope.length === 0) {
			for (const note of notices(current, recorded)) console.log(note);
		}
		if (errors.length) {
			console.error(errors.join("\n"));
			process.exit(1);
		}
		console.log(`size-budget ok (${paths.length} files)`);
	}
}
