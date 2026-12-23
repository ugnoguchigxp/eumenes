import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWeb } from "./web-build";
import { webBuildRevision } from "./web-build-cache";
import { createBuilds } from "./web-server";

let dir: string;
let entry: string;
beforeAll(() => {
	dir = mkdtempSync(join(tmpdir(), "web-server-"));
	entry = join(dir, "screen.ts");
	writeFileSync(entry, 'document.title = "one";');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a build that a later one overtakes gives way, and the later one is shown", async () => {
	const builds = createBuilds(join(dir, "builds"), entry);
	expect(() => builds.folders()).toThrow("not built yet");
	const overtaken = builds.build().then(
		() => "built",
		() => "gave way",
	);
	writeFileSync(entry, 'document.title = "two";');
	await builds.build();
	expect(await overtaken).toBe("gave way");
	expect(builds.folders()).toHaveLength(1);
	const [current] = builds.folders();
	expect(readFileSync(join(current!, "fixture.js"), "utf8")).toContain("two");
	builds.close();
	expect(existsSync(join(dir, "builds"))).toBe(false);
}, 60_000);

test("a build empties its own folder only", async () => {
	const source = join(dir, "source");
	mkdirSync(join(source, "assets"), { recursive: true });
	writeFileSync(join(source, "assets/drawing.svg"), "mine");
	await expect(buildWeb({ outDir: source, entry })).rejects.toThrow(
		"not a build",
	);
	expect(readdirSync(join(source, "assets"))).toEqual(["drawing.svg"]);
});

test("startup reuses an intact build with matching inputs; edits and apply build again", async () => {
	const source = join(dir, "cache-source");
	mkdirSync(source);
	const page = join(source, "index.html");
	const script = join(source, "screen.ts");
	writeFileSync(page, '<script type="module" src="./screen.ts"></script>');
	writeFileSync(script, 'document.title = "initial";');
	const base = join(dir, "persistent-builds");
	const readRevision = () => readFileSync(script, "utf8");
	const initial = createBuilds(base, page, readRevision);
	await initial.build(true);
	const first = initial.folders()[0]!;
	initial.close();

	const restarted = createBuilds(base, page, readRevision);
	await restarted.build(true);
	expect(restarted.folders()).toEqual([first]);
	restarted.close();

	writeFileSync(script, 'document.title = "edited";');
	const edited = createBuilds(base, page, readRevision);
	await edited.build(true);
	const [second] = edited.folders();
	expect(second).not.toBe(first);
	expect(edited.folders()[1]).toBe(first);
	const staged = await edited.prepare(new AbortController().signal);
	expect(edited.folders()).toEqual([second!, first]);
	staged.discard();
	expect(edited.folders()).toEqual([second!, first]);
	await edited.build();
	const applied = edited.folders()[0]!;
	expect(applied).not.toBe(second);
	edited.close();

	const html = readFileSync(join(applied, "index.html"), "utf8");
	const asset = /src="\/(assets\/[^"/]+\.js)"/.exec(html)?.[1];
	if (!asset) throw new Error("The page did not contain a built entry script");
	rmSync(join(applied, asset));
	const repaired = createBuilds(base, page, readRevision);
	await repaired.build(true);
	expect(repaired.folders()[0]).not.toBe(applied);
	repaired.close();
}, 60_000);

test("build inputs follow Web files and installed dependencies without capturing root docs", () => {
	const checkout = join(dir, "revision-inputs");
	mkdirSync(checkout);
	const git = (...args: string[]) =>
		expect(Bun.spawnSync(["git", ...args], { cwd: checkout }).exitCode).toBe(0);
	git("init", "-q");
	mkdirSync(join(checkout, "web"));
	mkdirSync(join(checkout, "node_modules/dependency/lib"), { recursive: true });
	const dependency = join(checkout, "node_modules/dependency/lib/index.js");
	writeFileSync(join(checkout, ".gitignore"), "node_modules/\n");
	writeFileSync(dependency, "export const version = 1;");
	const inputs = ["node_modules/dependency/lib/index.js"];
	const revision = () => webBuildRevision(checkout, inputs);
	const source = join(checkout, "web/screen.ts");
	writeFileSync(source, "export const view = 1;");
	git("add", "web/screen.ts");
	const initial = revision();
	expect(initial).toBeString();
	expect(revision()).toBe(initial);
	const doc = join(checkout, "README.md");
	writeFileSync(doc, "Notes for contributors.");
	expect(revision()).toBe(initial);
	writeFileSync(source, "export const view = 2;");
	const edited = revision();
	expect(edited).not.toBe(initial);
	writeFileSync(dependency, "export const version = 2;");
	const installed = revision();
	expect(installed).not.toBe(edited);
	mkdirSync(join(checkout, "node_modules/.cache"));
	writeFileSync(join(checkout, "node_modules/.cache/output"), "a build");
	expect(revision()).toBe(installed);
	expect(
		webBuildRevision(checkout, inputs, Date.now() - 1_000),
	).toBeUndefined();
	const asset = join(checkout, "web/new-asset.svg");
	writeFileSync(asset, "<svg></svg>");
	const added = revision();
	expect(added).not.toBe(installed);
	rmSync(asset);
	const removed = revision();
	expect(removed).not.toBe(edited);
	rmSync(source);
	expect(revision()).not.toBe(removed);
});
