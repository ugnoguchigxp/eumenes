import { afterAll, beforeEach, expect, test } from "bun:test";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vendorBackdrops } from "./vendor-backdrops";

const made: string[] = [];
let root: string;
let source: string;
const git = (...args: string[]) => {
	const { exitCode, stderr } = Bun.spawnSync(
		["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
		{ cwd: source },
	);
	if (exitCode) throw new Error(stderr.toString());
};
beforeEach(() => {
	const dir = mkdtempSync(join(tmpdir(), "vendor-backdrops-test-"));
	made.push(dir);
	root = join(dir, "app");
	source = join(dir, "scenery");
	mkdirSync(root);
	mkdirSync(join(source, "src"), { recursive: true });
	writeFileSync(
		join(source, "package.json"),
		JSON.stringify({
			name: "@eumenes/backdrops",
			version: "0.1.0",
			files: ["src"],
		}),
	);
	writeFileSync(join(source, "src/index.ts"), "export const sea = 1;\n");
	git("init", "-q");
	git("add", "-A");
	git("commit", "-qm", "first");
	writeFileSync(
		join(root, "package.json"),
		'{\n\t"name": "app",\n\t"dependencies": {\n\t\t"@eumenes/backdrops": "file:none"\n\t}\n}\n',
	);
});
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const vendored = () => readdirSync(join(root, "vendor/backdrops")).sort();
const installed = () =>
	readFileSync(
		join(root, "node_modules/@eumenes/backdrops/src/index.ts"),
		"utf8",
	);
const copies = () =>
	readdirSync(join(root, "node_modules/.bun")).filter((entry) =>
		entry.startsWith("@eumenes+backdrops@"),
	);
// (As the app's own bunfig and lockfile have it: each package in a folder of its own.)
const install = () => {
	const { exitCode, stderr } = Bun.spawnSync(
		[process.execPath, "install", "--linker", "isolated"],
		{ cwd: root },
	);
	if (exitCode) throw new Error(stderr.toString());
};

test("the CLI finds Generative3D beside the app and records its repository", () => {
	const script = "scripts/vendor-backdrops.ts";
	mkdirSync(join(root, "scripts"));
	copyFileSync(
		join(import.meta.dir, "vendor-backdrops.ts"),
		join(root, script),
	);
	const run = () =>
		Bun.spawnSync([process.execPath, script, "--committed"], { cwd: root });
	const missing = run();
	expect(missing.exitCode).toBe(1);
	expect(missing.stderr.toString()).toContain(
		"git clone https://github.com/ugnoguchigxp/Generative3D ",
	);
	renameSync(source, join(root, "../Generative3D"));
	// Match the isolated install used by the application and the other fixtures.
	writeFileSync(join(root, "bunfig.toml"), '[install]\nlinker = "isolated"\n');
	const result = run();
	if (result.exitCode) throw new Error(result.stderr.toString());
	const manifest = JSON.parse(
		readFileSync(join(root, "vendor/backdrops/manifest.json"), "utf8"),
	);
	expect(manifest.source).toBe("https://github.com/ugnoguchigxp/Generative3D");
	expect(manifest.package).toBe("@eumenes/backdrops");
	expect(manifest.dirty).toBe(false);
});

test("the tarball, its manifest and the install follow the source, and only the last one is kept", () => {
	const first = vendorBackdrops({ root, source, install });
	expect(first.changed).toBe("package");
	expect(first.manifest.dirty).toBe(false);
	expect(vendored()).toEqual([
		first.manifest.artifact,
		`${first.manifest.artifact}.sha256`,
		"manifest.json",
	]);
	expect(installed()).toBe("export const sea = 1;\n");
	const never = () => {
		throw new Error("nothing is to be installed");
	};
	expect(vendorBackdrops({ root, source, install: never }).changed).toBe(
		"nothing",
	);

	// Not committed: it comes along, and the manifest says so.
	writeFileSync(join(source, "src/index.ts"), "export const sea = 2;\n");
	writeFileSync(join(source, "notes.md"), "not a part of the package");
	const second = vendorBackdrops({ root, source, install });
	expect(second.changed).toBe("package");
	expect(second.manifest.dirty).toBe(true);
	expect(installed()).toBe("export const sea = 2;\n");
	expect(vendored()[0]).toBe(second.manifest.artifact);
	expect(vendored()).toHaveLength(3);
	expect(copies()).toHaveLength(1);

	// Committed since: the same files, so only the manifest changes. What does not go in does not count.
	git("commit", "-qam", "second");
	const third = vendorBackdrops({ root, source, install: never });
	expect(third.changed).toBe("manifest");
	expect(third.manifest).toMatchObject({
		dirty: false,
		sha256: second.manifest.sha256,
	});
	expect(
		JSON.parse(
			readFileSync(join(root, "vendor/backdrops/manifest.json"), "utf8"),
		),
	).toEqual(third.manifest);
});

test("only what is committed there is taken when asked, the same as from a clean source", () => {
	const clean = vendorBackdrops({ root, source, install });
	const never = () => {
		throw new Error("nothing is to be installed");
	};
	// Unfinished work: a changed file, a new one, and a package that would name more.
	writeFileSync(join(source, "src/index.ts"), "export const sea = 2;\n");
	writeFileSync(join(source, "src/island.ts"), "export const island = 1;\n");
	writeFileSync(
		join(source, "package.json"),
		JSON.stringify({
			name: "@eumenes/backdrops",
			version: "0.2.0",
			files: ["src", "more"],
		}),
	);
	const only = { root, source, committed: true };
	const same = vendorBackdrops({ ...only, install: never });
	expect(same.changed).toBe("nothing");
	expect(same.manifest).toEqual(clean.manifest);

	expect(vendorBackdrops({ root, source, install }).manifest).toMatchObject({
		dirty: true,
		version: "0.2.0",
	});
	const back = vendorBackdrops({ ...only, install });
	expect(back.changed).toBe("package");
	expect(back.manifest).toEqual(clean.manifest);
	expect(installed()).toBe("export const sea = 1;\n");
	expect(
		readdirSync(join(root, "node_modules/@eumenes/backdrops/src")),
	).toEqual(["index.ts"]);
	// Their files stay as they were.
	expect(readdirSync(join(source, "src")).sort()).toEqual([
		"index.ts",
		"island.ts",
	]);
});

test("what the package leaves out does not come along, committed or not", () => {
	const left = join(source, "src/island");
	mkdirSync(left);
	writeFileSync(join(left, "index.ts"), "export const island = 1;\n");
	writeFileSync(
		join(source, "package.json"),
		JSON.stringify({
			name: "@eumenes/backdrops",
			version: "0.1.0",
			files: ["src", "!src/island"],
		}),
	);
	git("add", "package.json");
	git("commit", "-qm", "without the island");
	const inside = () =>
		readdirSync(join(root, "node_modules/@eumenes/backdrops/src"));
	// Not committed, and yet all that goes in is.
	const first = vendorBackdrops({ root, source, install });
	expect(first.manifest.dirty).toBe(false);
	expect(inside()).toEqual(["index.ts"]);
	git("add", "-A");
	git("commit", "-qm", "the island");
	for (const committed of [false, true])
		expect(
			vendorBackdrops({ root, source, committed, install }).manifest.sha256,
		).toBe(first.manifest.sha256);
	expect(inside()).toEqual(["index.ts"]);
});

test("a failed install leaves everything as it was", () => {
	const paths = ["package.json", "bun.lock", "vendor/backdrops/manifest.json"];
	const state = () => [
		...vendored(),
		...paths.map((path) => readFileSync(join(root, path), "utf8")),
	];
	vendorBackdrops({ root, source, install });
	const before = state();
	writeFileSync(join(source, "src/index.ts"), "export const sea = 3;\n");
	let calls = 0;
	expect(() =>
		vendorBackdrops({
			root,
			source,
			install() {
				if (calls++) return install();
				writeFileSync(join(root, "bun.lock"), "half written");
				throw new Error("no network");
			},
		}),
	).toThrow("no network");
	expect(calls).toBe(2);
	expect(state()).toEqual(before);
	expect(installed()).toBe("export const sea = 1;\n");
	// The first time there is nothing to go back to.
	rmSync(join(root, "vendor"), { recursive: true });
	expect(() =>
		vendorBackdrops({
			root,
			source,
			install() {
				throw new Error("no network");
			},
		}),
	).toThrow("no network");
	expect(existsSync(join(root, "vendor/backdrops/manifest.json"))).toBe(false);
	expect(vendored()).toEqual([]);
});
