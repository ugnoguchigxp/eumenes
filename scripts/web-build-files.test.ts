import { afterAll, beforeEach, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	checkBuild,
	neighbourFiles,
	placeThread,
	threadSources,
} from "./web-build-files";

const made: string[] = [];
let source: string;
let out: string;
beforeEach(() => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "web-build-")));
	made.push(dir);
	source = join(dir, "source");
	out = join(dir, "out");
	mkdirSync(join(source, "assets"), { recursive: true });
	mkdirSync(join(out, "assets"), { recursive: true });
});
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const write = (path: string, text: string) =>
	writeFileSync(join(source, path), text);

/** Builds `main.ts` as the app is built and returns the script. */
async function build(
	threads = new Map<string, string>(),
	folders: readonly string[] = [source],
) {
	const result = await Bun.build({
		entrypoints: [join(source, "main.ts")],
		outdir: out,
		target: "browser",
		publicPath: "/",
		plugins: [neighbourFiles(out, folders, threads)],
		throw: false,
	});
	if (!result.success) throw new Error(result.logs.map(String).join("\n"));
	return readFileSync(join(out, "main.js"), "utf8");
}

test("a file named beside the source is written, and the source gets its address", async () => {
	write("assets/tree.glb", "a tree");
	write("assets/model.onnx", "a model");
	write(
		"main.ts",
		`import model from "./assets/model.onnx?url";
export const tree = new URL(
	"./assets/tree.glb?no-inline",
	import.meta.url,
).href;
export { model };`,
	);
	const script = await build();
	for (const [name, text] of [
		["tree", "a tree"],
		["model", "a model"],
	] as const) {
		const [, address] = new RegExp(`"(/assets/${name}-[^"]+)"`).exec(script)!;
		expect(readFileSync(join(out, address!), "utf8")).toBe(text);
	}
	expect(script).not.toContain("import.meta.url");
	await checkBuild(out);
});

test("each way of starting a thread is found and gets the address of the built one", async () => {
	write("thread.ts", "postMessage(1);");
	write("recorder.ts", "postMessage(2);");
	write(
		"main.ts",
		`import Recorder from "./recorder.ts?worker";
import address from "./recorder.ts?worker&url";
export const start = () => [
	new Worker(new URL("./thread.ts", import.meta.url), { type: "module" }),
	new Recorder(),
	address,
];`,
	);
	write("main.test.ts", 'new Worker(new URL("./other.ts", import.meta.url));');
	const found = await threadSources([source]);
	expect(found).toEqual([
		join(source, "recorder.ts"),
		join(source, "thread.ts"),
	]);
	const threads = new Map<string, string>();
	for (const path of found)
		threads.set(path, await placeThread(out, path, readFileSync(path, "utf8")));
	const script = await build(threads);
	for (const address of threads.values()) expect(script).toContain(address);
	await checkBuild(out);
});

test("a file that is not there, or that the build cannot follow, stops it", async () => {
	write("main.ts", 'export const a = new URL("./gone.glb", import.meta.url);');
	await expect(build()).rejects.toThrow("gone.glb");
	write(
		"main.ts",
		"export const a = (name: string) => new URL(`./${name}.glb`, import.meta.url);",
	);
	await expect(build()).rejects.toThrow("cannot follow");
});

test("an installed package's files and threads are written too, and what it depends on is left alone", async () => {
	const installed = join(source, "node_modules/scenery/src");
	const other = join(installed, "node_modules/other");
	for (const dir of [installed, other]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(installed, "tree.glb"), "a tree");
	writeFileSync(join(installed, "thread.ts"), "postMessage(1);");
	writeFileSync(
		join(installed, "index.ts"),
		`export const tree = new URL("./tree.glb", import.meta.url).href;
export const start = () => new Worker(new URL("./thread.ts", import.meta.url));`,
	);
	writeFileSync(
		join(other, "index.ts"),
		'new Worker(new URL("./its-own.ts", import.meta.url));',
	);
	write("main.ts", 'export * from "./node_modules/scenery/src/index";');
	// Whoever builds has to name the package: an installed one is not the app's own code.
	expect(await threadSources([source])).toEqual([]);
	const found = await threadSources([source, installed]);
	expect(found).toEqual([join(installed, "thread.ts")]);
	const threads = new Map([
		[found[0]!, await placeThread(out, found[0]!, "postMessage(1);")],
	]);
	const script = await build(threads, [source, installed]);
	expect(script).toContain(threads.get(found[0]!)!);
	const [, address] = /"(\/assets\/tree-[^"]+)"/.exec(script)!;
	expect(readFileSync(join(out, address!), "utf8")).toBe("a tree");
	await checkBuild(out);
});

test("a finished build is refused while a script still names a file by where its source lay", async () => {
	mkdirSync(join(source, "node_modules/scenery"), { recursive: true });
	write("node_modules/scenery/tree.glb", "a tree");
	write(
		"node_modules/scenery/index.ts",
		'export const tree = new URL("./tree.glb", import.meta.url).href;',
	);
	write("main.ts", 'export * from "./node_modules/scenery/index";');
	// The package was not named, so Bun ends well without the file.
	await build();
	await expect(checkBuild(out)).rejects.toThrow("./tree.glb");
	// As the smaller production build writes it, and with a folder above.
	writeFileSync(
		join(out, "main.js"),
		'var a=new URL("../b/tree.webp",import.meta.url).href;',
	);
	await expect(checkBuild(out)).rejects.toThrow("../b/tree.webp");
	// Without the dot it is an address of its own, which the speech runtime works out while it runs.
	writeFileSync(
		join(out, "main.js"),
		'var a=new URL("runtime.wasm",import.meta.url).href;',
	);
	await checkBuild(out);
});

test("a finished build is refused for an address without a file and for layers out of order", async () => {
	const page = (name: string) =>
		writeFileSync(
			join(out, "index.html"),
			`<link rel="stylesheet" href="/assets/${name}.css">`,
		);
	const sheet = (name: string, text: string) =>
		writeFileSync(join(out, `assets/${name}.css`), text);
	page("page");
	await expect(checkBuild(out)).rejects.toThrow("/assets/page.css");
	sheet(
		"page",
		"@layer components{.a{color:red}}@layer theme,base,components;",
	);
	await expect(checkBuild(out)).rejects.toThrow("order of the layers");
	sheet(
		"page",
		"@layer properties, theme, base, components, utilities;@layer components{.a{color:red}}",
	);
	sheet("part", ".unread{color:red}");
	await checkBuild(out);
	expect(existsSync(join(out, "assets/part.css"))).toBe(false);
	expect(readdirSync(join(out, "assets"))).toEqual(["page.css"]);
});
