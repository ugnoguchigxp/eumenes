import {
	constants,
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import type { BunPlugin } from "bun";

/** `./scene.glb` or `./thread.ts` as the source writes the address of the file beside it. */
const neighbour =
	/new URL\(\s*"(\.{1,2}\/[^"?]+)(?:\?[\w-]+)?",\s*import\.meta\.url,?\s*\)/g;
const thread =
	/new Worker\(\s*new URL\(\s*"([^"]+)"|from "([^"?]+)\?worker(?:&url)?"/g;
const script = /\.[cm]?[jt]sx?$/;

const named = (path: string, bytes: Uint8Array | string, extension: string) =>
	`${basename(path, extname(path))}-${Bun.hash(bytes).toString(36)}${extension}`;

/** Below the folder and its own: not of a package installed inside it, which has to be named itself. */
const within = (folder: string, path: string) =>
	path.startsWith(`${folder}/`) &&
	!path.slice(folder.length).includes("/node_modules/");

/** Copies one file or folder. On APFS the copy shares the original's blocks and takes no room. */
export function place(from: string, to: string) {
	mkdirSync(dirname(to), { recursive: true });
	copyFileSync(from, to, constants.COPYFILE_FICLONE);
}

/** Where the threads that the source starts lie. Tests and their screens are not the app. */
export async function threadSources(folders: readonly string[]) {
	const found = new Set<string>();
	for (const folder of folders)
		for await (const path of new Bun.Glob("**/*.{ts,tsx}").scan({
			cwd: folder,
			absolute: true,
		})) {
			if (/\.(test|fixture)\./.test(path) || !within(folder, path)) continue;
			for (const match of (await Bun.file(path).text()).matchAll(thread))
				found.add(resolve(dirname(path), (match[1] ?? match[2])!));
		}
	return [...found].sort();
}

/** Writes a built thread under a name that changes with what is in it. Returns its address. */
export async function placeThread(outDir: string, path: string, text: string) {
	const name = named(path, text, ".js");
	await Bun.write(join(outDir, "assets", name), text);
	return `/assets/${name}`;
}

/**
 * Bun.build answers "success" and leaves the file out for `new URL("./x.glb", import.meta.url)` and for a thread
 * started that way, and does not resolve `?worker` and `?url` at all (1.5.0). This writes the files and puts their
 * addresses in the source; a file that is not there stops the build.
 */
export function neighbourFiles(
	outDir: string,
	folders: readonly string[],
	threads: ReadonlyMap<string, string>,
	input?: (path: string) => void,
): BunPlugin {
	const address = (path: string) => {
		if (script.test(path)) {
			const built = threads.get(path);
			if (!built) throw new Error(`No thread was built from ${path}`);
			return built;
		}
		if (!existsSync(path)) throw new Error(`There is no file ${path}`);
		input?.(path);
		const name = named(path, readFileSync(path), extname(path));
		place(path, join(outDir, "assets", name));
		return `/assets/${name}`;
	};
	return {
		name: "neighbour-files",
		setup(build) {
			build.onResolve({ filter: /\?(worker|url|worker&url)$/ }, (args) => {
				const [path, query] = args.path.split("?") as [string, string];
				const from = dirname(args.importer);
				return {
					path: `${path.startsWith(".") ? resolve(from, path) : Bun.resolveSync(path, from)}?${query}`,
					namespace: "neighbour",
				};
			});
			build.onLoad({ filter: /.*/, namespace: "neighbour" }, (args) => {
				const [path, query] = args.path.split("?") as [string, string];
				const url = JSON.stringify(address(path));
				return {
					loader: "js",
					contents:
						query === "worker"
							? `export default class { constructor(options) { return new Worker(${url}, { type: "module", ...options }); } }`
							: `export default ${url}`,
				};
			});
			build.onLoad({ filter: /\.tsx?$/ }, async (args) => {
				if (!folders.some((folder) => within(folder, args.path))) return;
				const text = await Bun.file(args.path).text();
				if (!text.includes("import.meta.url")) return;
				const contents = text.replace(
					neighbour,
					(_, path: string) =>
						`new URL(${JSON.stringify(address(resolve(dirname(args.path), path)))}, location.origin)`,
				);
				if (/new URL\([^)]*import\.meta\.url/.test(contents))
					throw new Error(
						`${args.path} names a file in a way the build cannot follow: write new URL("./file", import.meta.url)`,
					);
				return { contents, loader: args.path.endsWith("x") ? "tsx" : "ts" };
			});
		},
	};
}

/** Stops a build that would end well and show wrongly. */
export async function checkBuild(outDir: string) {
	// Each address that the built files name has to be a file among them.
	const addresses = new Set<string>();
	// A file still named by where its source lay was left out, and Bun says nothing of it.
	const left = new Set<string>();
	const sheets = new Map<string, string>();
	for await (const path of new Bun.Glob("**/*.{js,css,html}").scan(outDir)) {
		const text = await Bun.file(join(outDir, path)).text();
		if (path.endsWith(".css")) sheets.set(path, text);
		for (const match of text.matchAll(
			/["'(](\/(?:assets|avatars)\/[\w.@-]+\.\w+)["')]/g,
		))
			addresses.add(match[1]!);
		for (const match of text.matchAll(
			/new URL\(\s*["'`](\.{1,2}\/[^"'`]+)["'`],\s*import\.meta\.url/g,
		))
			left.add(match[1]!);
	}
	if (left.size)
		throw new Error(
			`The build left out files that its scripts name: ${[...left].slice(0, 5).join(", ")}${left.size > 5 ? ` and ${left.size - 5} more` : ""}. The package they lie in has to be among the folders of web-build.ts.`,
		);
	const missing = [...addresses].filter(
		(path) => !existsSync(join(outDir, path)),
	);
	if (missing.length)
		throw new Error(
			`The build names files that it did not write: ${missing.join(", ")}`,
		);
	for (const [path, text] of sheets) {
		// The page's one stylesheet holds the rules of the parts loaded later too. Bun also writes one beside each of
		// those parts, which nothing reads.
		if (path.startsWith("assets/") && !addresses.has(`/${path}`)) {
			rmSync(join(outDir, path));
			rmSync(join(outDir, `${path}.map`), { force: true });
			continue;
		}
		// The first mention of a layer settles its place, and the parts' own styles may come before Tailwind's.
		const first = /@layer[^{;]*[{;]/.exec(text)?.[0];
		if (first && !/^@layer properties[,;]/.test(first))
			throw new Error(
				`${path} opens with "${first}" and so changes the order of the layers. The file it comes from has to declare the order first, as Tabs.css does.`,
			);
	}
}
