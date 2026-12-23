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
