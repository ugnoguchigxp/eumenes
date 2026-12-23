import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import ts from "@typescript/typescript6";
import {
	closure,
	type Depends,
	type Domain,
	dependsOf,
	domains,
	type Layer,
	ownedPaths,
} from "./domains";

const root = resolve(import.meta.dir, "..");
function owner(path: string): { domain: Domain; root: string } | null {
	for (const domain of Object.keys(domains) as Domain[])
		for (const location of ownedPaths(domain)) {
			if (!location) continue;
			const base = resolve(root, location);
			if (path === base || path.startsWith(`${base}${sep}`))
				return { domain: domain as Domain, root: base };
		}
	return null;
}

type Reference = { spec: string | null };
/** Every module reference: import/export-from, dynamic import() and import("…") types. */
function references(tree: ts.SourceFile): Reference[] {
	const found: Reference[] = [];
	const visit = (node: ts.Node) => {
		if (
			(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
			node.moduleSpecifier
		) {
			if (ts.isStringLiteral(node.moduleSpecifier))
				found.push({ spec: node.moduleSpecifier.text });
		} else if (
			ts.isCallExpression(node) &&
			node.expression.kind === ts.SyntaxKind.ImportKeyword
		) {
			const arg = node.arguments[0];
			found.push({
				spec:
					arg &&
					(ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))
						? arg.text
						: null,
			});
		} else if (ts.isImportTypeNode(node)) {
			if (
				ts.isLiteralTypeNode(node.argument) &&
				ts.isStringLiteral(node.argument.literal)
			)
				found.push({ spec: node.argument.literal.text });
		}
		ts.forEachChild(node, visit);
	};
	visit(tree);
	return found;
}

const isTestFile = (path: string) =>
	path.includes(`${sep}test${sep}`) || /\.test\.[tj]sx?$/.test(path);
const isFixtureFile = (path: string) => /\.fixture\.[tj]sx?$/.test(path);
const inside = (path: string, dir: string) =>
	path === resolve(root, dir) || path.startsWith(`${resolve(root, dir)}${sep}`);
/** An app's screen code (`apps/<app>/web`, `apps/<app>/components`) is Web code. */
const appScreenCode = (path: string) =>
	/^apps\/[a-z0-9-]+\/(web|components)\//.test(posix(relative(root, path)));
/** Which dependency list governs this file: tests see everything, web code only `web`. */
const fileLayer = (path: string): Layer =>
	isTestFile(path)
		? "test"
		: inside(path, "web/src") ||
			  inside(path, "packages/artifact-ui") ||
			  inside(path, standalone.dir) ||
			  appScreenCode(path)
			? "web"
			: "api";
const apiContracts = /^api\/domains\/[a-z0-9-]+\/contracts$/;
/** World's host contracts import vendor types; web/client may only use its view contract. */
const worldViewContract = "api/domains/world/contracts/view";
const worldContracts = "api/domains/world/contracts";
const layerOf = (path: string) =>
	inside(path, "web/src") || appScreenCode(path)
		? "web"
		: inside(path, "client")
			? "client"
			: inside(path, "cli")
				? "cli"
				: null;
/** Layer rules for code outside a backend domain (tests are exempt: they wire everything). */
function checkLayer(
	name: string,
	path: string,
	spec: string,
	target: string,
): string[] {
	const layer = layerOf(path);
	if (!layer || isTestFile(path)) return [];
	const rel = relative(root, target).split(sep).join("/");
	if (rel.startsWith("..")) return [];
	if (layer === "web" || layer === "client") {
		if (rel === worldContracts || rel === `${worldContracts}/index`)
			return [
				`${name}: ${layer} import ${spec} must use ${worldViewContract}, not the world host contracts`,
			];
		if (rel === worldViewContract) return [];
		if (inside(target, "api") && !apiContracts.test(rel))
			return [
				`${name}: ${layer} import ${spec} must use api/domains/<domain>/contracts`,
			];
		return [];
	}
	if (
		inside(target, "api") &&
		!apiContracts.test(rel) &&
		rel !== "api/infrastructure/auth-config"
	)
		return [
			`${name}: cli import ${spec} may only use client/**, api/domains/<domain>/contracts or api/infrastructure/auth-config`,
		];
	if (inside(target, "web"))
		return [`${name}: cli import ${spec} must not reach web/**`];
	return [];
}

const posix = (path: string) => path.split(sep).join("/");
const aliasPrefixes = ["@/", "~/", "api/", "web/"];
/** `api/application/**` and an app's application may reach a domain only through its public entry or contracts. */
function checkApplication(
	name: string,
	path: string,
	spec: string,
	target: string,
): string[] {
	if (
		!inside(path, "api/application") &&
		!/^apps\/[a-z0-9-]+\/application\//.test(posix(relative(root, path)))
	)
		return [];
	const match = /^api\/domains\/([a-z0-9-]+)(?:\/(.*))?$/.exec(
		posix(relative(root, target)),
	);
	if (!match) return [];
	const [, domain, rest = ""] = match;
	const tests = isTestFile(path) || isFixtureFile(path);
	const allowed =
		rest === "" ||
		rest === "index" ||
		rest === "contracts" ||
		rest.startsWith("contracts/") ||
		(tests && (rest === "test" || rest.startsWith("test/")));
	return allowed
		? []
		: [`${name}: application must use ${domain} public entry (${spec})`];
}
/**
 * The host's entries into the apps, each for one host layer only: the host names no app and imports only these.
 * The server registry (adapters, SQLite) stays out of the Web and the domains; the screen registries out of the server.
 */
const appRegistries: Record<string, string[]> = {
	"apps/server": ["api/application", "scripts"],
	"apps/schemas": ["api/domains/capabilities/contracts"],
	"apps/views": ["packages/artifact-ui/src"],
	"apps/web": ["web/src"],
};
/** The parts of an app, and the parts (of the same app) each may import. */
const appParts: Record<string, string[]> = {
	domain: ["domain"],
	application: ["application", "domain"],
	web: ["web", "components"],
	components: ["components"],
};
/** What the apps' own top-level modules may reach: registries the parts they expose, shared modules nothing of an app. */
const appTopLevel: Record<string, { parts: string[]; shared: string[] }> = {
	"apps/server": {
		parts: ["application", "domain"],
		shared: ["apps/contracts"],
	},
	"apps/schemas": { parts: ["domain"], shared: [] },
	"apps/views": { parts: ["web"], shared: [] },
	"apps/web": { parts: ["web"], shared: [] },
	"apps/contracts": { parts: [], shared: [] },
	"apps/system-context": { parts: [], shared: [] },
	"apps/component-test-env": { parts: [], shared: [] },
};
/** The shared modules each part of an app may use (the host's ports, the SystemContext, the component-test environment). */
const appShared: Record<string, string[]> = {
	domain: [],
	application: ["apps/contracts", "apps/system-context"],
	web: ["apps/component-test-env"],
	components: ["apps/component-test-env"],
};
const appRel = (path: string) =>
	posix(relative(root, path)).replace(/\.(tsx?|json)$/, "");
/** The app (`apps/<app>`) and its part a path is inside, or null for the host and the apps' top-level modules. */
function appOf(path: string): { app: string; part: string } | null {
	const match = /^apps\/([a-z0-9-]+)\/([^/]+)(\/|$)/.exec(appRel(path));
	return match ? { app: match[1]!, part: match[2]! } : null;
}
/**
 * The line between the host and the apps on it: the host reaches the apps only through their registries (each for
 * its own layer), an app reaches no other app, and inside an app the server parts and the screen parts stay apart.
 * An app's components use the host only through package entries (`@eumenes/design-system`), never a relative path.
 */
function checkApps(
	name: string,
	path: string,
	spec: string,
	target: string,
): string[] {
	const from = appOf(path);
	if (from?.part === "components" && !inside(target, "apps"))
		return [
			`${name}: app components must use the host through package entries (${spec})`,
		];
	if (!inside(target, "apps")) return [];
	const rel = appRel(target);
	const to = appOf(target);
	if (!inside(path, "apps")) {
		if (inside(path, "tests")) return [];
		const layers = appRegistries[rel];
		if (!layers)
			return [
				`${name}: the host may import apps only through ${Object.keys(appRegistries).join(", ")} (${spec})`,
			];
		return layers.some((layer) => inside(path, layer))
			? []
			: [`${name}: ${rel} is for ${layers.join(", ")} only (${spec})`];
	}
	if (!from) {
		const own = appTopLevel[appRel(path)];
		if (
			inside(target, "apps/.s11tnext") &&
			appRel(path) === "apps/system-context"
		)
			return [];
		if (own && (to ? own.parts.includes(to.part) : own.shared.includes(rel)))
			return [];
		return [`${name}: ${appRel(path)} must not import ${rel} (${spec})`];
	}
	if (!to) {
		return (appShared[from.part] ?? []).includes(rel)
			? []
			: [`${name}: app ${from.part} must not import ${rel} (${spec})`];
	}
	if (to.app !== from.app)
		return [`${name}: app ${from.app} must not import app ${to.app} (${spec})`];
	return (appParts[from.part] ?? []).includes(to.part)
		? []
		: [`${name}: app ${from.part} must not import its ${to.part} (${spec})`];
}

/** `api/infrastructure/**` is the lowest layer: no domains, no application. */
function checkInfrastructure(
	name: string,
	path: string,
	spec: string,
	target: string,
): string[] {
	if (!inside(path, "api/infrastructure") || isTestFile(path)) return [];
	return inside(target, "api/domains") || inside(target, "api/application")
		? [`${name}: infrastructure must not import domains/application (${spec})`]
		: [];
}

/**
 * Domain public entries (`api/domains/<name>` or its `index`) that this file imports directly.
 * The same module walk as the boundary checks. Transitive imports are not followed.
 */
export function applicationDomainEntries(name: string, text: string): Domain[] {
	const path = resolve(root, name);
	if (
		!inside(path, "api/application") &&
		!/^apps\/[a-z0-9-]+\/application\//.test(posix(relative(root, path)))
	)
		return [];
	const found = new Set<Domain>();
	const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
	for (const { spec } of references(tree)) {
		if (!spec?.startsWith(".")) continue;
		const target = posix(relative(root, resolve(dirname(path), spec)));
		const match = /^api\/domains\/([a-z0-9-]+)(?:\/index(?:\.tsx?)?)?$/.exec(
			target,
		);
		const domain = match?.[1];
		if (domain && Object.hasOwn(domains, domain)) found.add(domain as Domain);
	}
	return [...found];
}

/**
 * A package that is to be able to leave this repository: it reads nothing outside its own folder, and
 * is read only by its name, whose `exports` say what is there. Its entries count as its domain's.
 */
const standalone = { dir: "packages/backdrops", name: "@eumenes/backdrops" };
const entersStandalone = (spec: string) =>
	spec === standalone.name || spec.startsWith(`${standalone.name}/`);
/** Its entries that only tests may read. */
const forTests = new RegExp(`^${standalone.name}/testing(/|$)`);
function checkStandalone(
	name: string,
	path: string,
	spec: string,
	target: string,
): string[] {
	const from = inside(path, standalone.dir);
	if (from === inside(target, standalone.dir)) return [];
	return [
		from
			? `${name}: ${standalone.name} must not import ${spec}: nothing outside its folder`
			: `${name}: import ${spec} must use an entry of ${standalone.name}`,
	];
}

/** Checks one file's source text; `name` is only used in messages. Optionally records edges for unused-dep check. */
export function checkSource(
	name: string,
	text: string,
	edges?: Record<Layer, Set<string>>,
): string[] {
	const errors: string[] = [];
	const path = resolve(root, name);
	const source = owner(path);
	const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
	for (const { spec } of references(tree)) {
		if (spec === null) {
			errors.push(`${name}: boundary_dynamic_specifier`);
			continue;
		}
		if (entersStandalone(spec)) {
			if (source?.domain === "backdrops") continue;
			const tests = isTestFile(path) || isFixtureFile(path);
			if (forTests.test(spec) && !tests)
				errors.push(`${name}: ${spec} is for tests only`);
			if (!source) {
				if (!tests) errors.push(`${name}: only a domain may read ${spec}`);
				continue;
			}
			const layer = fileLayer(path);
			edges?.[layer].add(`${source.domain} -> backdrops`);
			if (
				!(
					layer === "test"
						? closure(source.domain, "test")
						: dependsOf(source.domain, layer)
				).includes("backdrops")
			)
				errors.push(
					`${name}: forbidden dependency ${source.domain} -> backdrops`,
				);
			continue;
		}
		if (!spec.startsWith(".")) {
			if (aliasPrefixes.some((prefix) => spec.startsWith(prefix)))
				errors.push(`${name}: boundary_alias_forbidden (${spec})`);
			continue;
		}
		const targetPath = resolve(dirname(path), spec);
		errors.push(...checkStandalone(name, path, spec, targetPath));
		if (
			inside(path, "packages/coding-runner") &&
			["api", "web", "client", "cli"].some((dir) => inside(targetPath, dir))
		)
			errors.push(`${name}: coding-runner must not import product layers`);
		if (
			inside(path, "api/domains/coding") &&
			!isTestFile(path) &&
			inside(targetPath, "packages/coding-runner") &&
			!["contracts", "client"].some(
				(entry) =>
					targetPath === resolve(root, `packages/coding-runner/src/${entry}`),
			)
		)
			errors.push(`${name}: coding must use runner contracts/client entry`);
		errors.push(...checkLayer(name, path, spec, targetPath));
		errors.push(...checkApps(name, path, spec, targetPath));
		errors.push(...checkApplication(name, path, spec, targetPath));
		errors.push(...checkInfrastructure(name, path, spec, targetPath));
		if (!source) continue;
		const target = owner(targetPath);
		if (!target || target.domain === source.domain) continue;
		const layer = fileLayer(path);
		if (edges) edges[layer].add(`${source.domain} -> ${target.domain}`);
		const allowed = (
			layer === "test"
				? closure(source.domain, "test")
				: dependsOf(source.domain, layer)
		).includes(target.domain);
		if (!allowed)
			errors.push(
				`${name}: forbidden dependency ${source.domain} -> ${target.domain}`,
			);
		const suffix = relative(target.root, targetPath);
		if (suffix !== "" && suffix !== "contracts")
			errors.push(
				`${name}: import ${spec} bypasses ${target.domain} public entry`,
			);
	}
	return errors;
}

const checked = (path: string) =>
	owner(path) ||
	layerOf(path) ||
	inside(path, "api/application") ||
	inside(path, "api/infrastructure") ||
	inside(path, "apps") ||
	inside(path, standalone.dir);

/** Tests and scripts wire everything, but they too enter the standalone package by its name. */
function checkEntering(name: string, text: string): string[] {
	const path = resolve(root, name);
	const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
	return references(tree).flatMap(({ spec }) =>
		spec?.startsWith(".")
			? checkStandalone(name, path, spec, resolve(dirname(path), spec))
			: [],
	);
}
const wiring = ["tests", "scripts"];

/** Actual domain -> domain edges (`a -> b`) per file layer. */
export function actualEdges(files: string[]): Record<Layer, Set<string>> {
	const edges: Record<Layer, Set<string>> = {
		api: new Set(),
		web: new Set(),
		test: new Set(),
	};
	for (const name of files) {
		const path = resolve(root, name);
		const source = owner(path);
		if (!source || !existsSync(path) || !/\.[cm]?[tj]sx?$/.test(path)) continue;
		const tree = ts.createSourceFile(
			path,
			readFileSync(path, "utf8"),
			ts.ScriptTarget.Latest,
			true,
		);
		for (const { spec } of references(tree)) {
			if (spec && entersStandalone(spec) && source.domain !== "backdrops")
				edges[fileLayer(path)].add(`${source.domain} -> backdrops`);
			if (!spec?.startsWith(".")) continue;
			const target = owner(resolve(dirname(path), spec));
			if (target && target.domain !== source.domain)
				edges[fileLayer(path)].add(`${source.domain} -> ${target.domain}`);
		}
	}
	return edges;
}

function unusedFromEdges(edges: Record<Layer, Set<string>>): string[] {
	const errors: string[] = [];
	for (const domain of Object.keys(domains) as Domain[])
		for (const layer of ["api", "web", "test"] as const)
			for (const dep of domains[domain].depends[layer])
				if (!edges[layer].has(`${domain} -> ${dep}`))
					errors.push(`unused dependency ${domain} -> ${dep} (${layer})`);
	return errors;
}

/** Declared dependencies no file uses. Needs the whole tree, so `--all` only. */
export function unusedDependencies(files: string[]): string[] {
	return unusedFromEdges(actualEdges(files));
}

/** Single-pass check of both boundary rules and unused declared dependencies. */
export function checkBoundariesAndUnused(files: string[]): string[] {
	const errors = checkTiers();
	const edges: Record<Layer, Set<string>> = {
		api: new Set(),
		web: new Set(),
		test: new Set(),
	};
	for (const name of files) {
		const path = resolve(root, name);
		if (!existsSync(path) || !/\.[cm]?[tj]sx?$/.test(path)) continue;
		if (wiring.some((dir) => inside(path, dir)))
			errors.push(...checkEntering(name, readFileSync(path, "utf8")));
		else if (checked(path))
			errors.push(...checkSource(name, readFileSync(path, "utf8"), edges));
	}
	errors.push(...unusedFromEdges(edges));
	return errors;
}

/** Every declared dependency (api, web or test) must point to a strictly lower tier. */
export function checkTiers(
	graph: Record<string, { tier: number; depends: Depends }> = domains,
): string[] {
	const errors: string[] = [];
	for (const [name, info] of Object.entries(graph))
		for (const layer of ["api", "web", "test"] as const)
			for (const dep of info.depends[layer]) {
				const target = graph[dep];
				if (!target) errors.push(`unknown dependency ${name} -> ${dep}`);
				else if (target.tier >= info.tier)
					errors.push(
						`tier violation ${name} (tier ${info.tier}) -> ${dep} (tier ${target.tier}) (${layer}): dependencies must point to a lower tier`,
					);
			}
	return errors;
}

export function checkBoundaries(files: string[]): string[] {
	const errors = checkTiers();
	for (const name of files) {
		const path = resolve(root, name);
		if (!checked(path) || !existsSync(path)) continue;
		if (!/\.[cm]?[tj]sx?$/.test(path)) continue;
		errors.push(...checkSource(name, readFileSync(path, "utf8")));
	}
	for (const domain of Object.keys(domains) as Domain[]) {
		for (const layer of ["api", "web", "test"] as const)
			if (closure(domain, layer).length > Object.keys(domains).length)
				errors.push(`cycle from ${domain} (${layer})`);
	}
	return errors;
}

const skipped = new Set([
	"node_modules",
	"dist-web",
	"verification-reports",
	".git",
	"test-results",
	"playwright-report",
]);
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
/** Every checked source file of the product, relative to the repository root. */
export function allSourceFiles(): string[] {
	return [
		"api",
		"apps",
		"web/src",
		"client",
		"cli",
		"packages/artifact-ui/src",
		"packages/coding-runner/src",
		"packages/coding-runner/test",
		"packages/backdrops/src",
		"packages/backdrops/test",
		"packages/backdrops/browser",
		...wiring,
	]
		.flatMap((dir) => walk(join(root, dir)))
		.filter((file) => /\.tsx?$/.test(file))
		.map((file) => relative(root, file));
}

if (import.meta.main) {
	const files = allSourceFiles();
	if (process.argv.includes("--report")) {
		const edges = actualEdges(files);
		for (const layer of ["api", "web", "test"] as const)
			console.log(
				`${layer}:\n${[...edges[layer]]
					.sort()
					.map((edge) => `  ${edge}`)
					.join("\n")}`,
			);
	} else {
		const errors = checkBoundariesAndUnused(files);
		if (errors.length) {
			console.error(errors.join("\n"));
			process.exit(1);
		}
		console.log(`boundaries ok (${files.length} files)`);
	}
}
