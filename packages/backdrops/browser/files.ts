import { existsSync } from "node:fs";
import { join } from "node:path";

/** What a test page has to be given beside its own script, which Bun builds without the files it names. */
const src = join(import.meta.dirname, "../src");
/** The threads of the parts, each to be built into a file of its own name. */
export const workers = [
	"mountains/mountain-worker.ts",
	"mountains/skyline-worker.ts",
	"dunes/dune-worker.ts",
	"shoal/shoal-worker.ts",
	"trees/tree-worker.ts",
	"volcano/lava-worker.ts",
].map((path) => join(src, "parts", path));

/** Where models and pictures lie. */
const folders = [
	"parts/creatures/assets",
	"parts/birds/assets",
	"parts/megacity/assets",
	"parts/steamtown/assets",
	"parts/ringtown/assets",
	"parts/hangar/assets",
	"parts/craft/assets",
].map((path) => join(src, path));
const types: Record<string, string> = {
	glb: "model/gltf-binary",
	webp: "image/webp",
	avif: "image/avif",
};
/** The answer to a request for `path`: one of the threads, as built into `directory`, or a model or picture. */
export function fileAt(directory: string, path: string) {
	const [, name, type] =
		/^\/assets\/([a-z0-9-]+\.(glb|webp|avif))$/.exec(path) ?? [];
	const folder = name && folders.find((at) => existsSync(join(at, name)));
	if (folder) return { contentType: types[type!]!, path: join(folder, name) };
	if (!/^\/[a-z]+-worker\.ts$/.test(path)) return;
	return {
		contentType: "text/javascript",
		path: join(directory, path.slice(1).replace(".ts", ".js")),
	};
}
