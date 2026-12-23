import {
	cpSync,
	constants,
	existsSync,
	mkdirSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import tailwind from "bun-plugin-tailwind";
import type { BuildConfig } from "bun";
import {
	checkBuild,
	neighbourFiles,
	placeThread,
	threadSources,
} from "./web-build-files";

const root = resolve(import.meta.dir, "..");
/** Where the app's own screen code lies. */
const folders = ["web", "packages", "apps", "tests"].map((path) =>
	join(root, path),
);
const threadFolders = ["web/src", "packages/backdrops/src", "apps"].map(
	(path) => join(root, path),
);

export type WebBuild = {
	outDir: string;
	development?: boolean;
	/** A test's own small screen in place of the app: a page, or a script that becomes fixture.js and fixture.css. */
	entry?: string;
};

/** Marks a folder as a build's, which the next build may empty. */
const marker = ".eumenes-web-build";

function emptied(outDir: string) {
	if (
		existsSync(outDir) &&
		readdirSync(outDir).length &&
		!existsSync(join(outDir, marker))
	)
		throw new Error(`${outDir} holds something that is not a build`);
	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(join(outDir, "assets"), { recursive: true });
	writeFileSync(join(outDir, marker), "");
}

async function build(config: BuildConfig) {
	const result = await Bun.build({ ...config, throw: false });
	if (result.success) return result;
	throw new Error(
		result.logs
			.filter((log) => log.level === "error")
			.map(({ message, position: at }) =>
				at ? `${message}\n    at ${at.file}:${at.line}:${at.column}` : message,
			)
			.join("\n") || "Bun.build failed without saying why",
	);
}

/** Builds the screen into `outDir`, which it empties first. The app, its tests and the development server use this one. */
export async function buildWeb({ outDir, development, entry }: WebBuild) {
	emptied(outDir);
	const script = !!entry && !entry.endsWith(".html");
	const name = development ? "development" : "production";
	const mode = {
		target: "browser",
		minify: !development,
		conditions: name,
		define: {
			"process.env.NODE_ENV": JSON.stringify(name),
			// Some libraries ask here instead whether they run in production.
			"import.meta.env": JSON.stringify({ MODE: name }),
			"import.meta.env.MODE": JSON.stringify(name),
		},
	} as const;
	// The threads first, each a build of its own: a build started from inside a plugin never ends beside Tailwind's.
	const threads = new Map<string, string>();
	await Promise.all(
		(await threadSources(threadFolders)).map(async (path) => {
			const { outputs } = await build({
				...mode,
				entrypoints: [path],
				plugins: [neighbourFiles(outDir, folders, threads)],
			});
			threads.set(
				path,
				await placeThread(outDir, path, await outputs[0]!.text()),
			);
		}),
	);
	await build({
		...mode,
		entrypoints: [entry ?? join(root, "web/index.html")],
		outdir: outDir,
		// A test puts its one script straight into a page that no server stands behind.
		...(script ? { format: "iife" as const } : { splitting: true }),
		publicPath: "/",
		sourcemap: development ? "linked" : "none",
		naming: {
			entry: script ? "fixture.[ext]" : "[name].[ext]",
			chunk: "assets/[name]-[hash].[ext]",
			asset: "assets/[name]-[hash].[ext]",
		},
		plugins: [tailwind, neighbourFiles(outDir, folders, threads)],
	});
	if (!entry) {
		const copied = { recursive: true, mode: constants.COPYFILE_FICLONE };
		cpSync(join(root, "web/public"), outDir, copied);
		// The drawing editor's fonts come from here, not from its makers' service.
		cpSync(
			join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts"),
			join(outDir, "excalidraw-assets/fonts"),
			copied,
		);
	}
	await checkBuild(outDir);
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			out: { type: "string", default: join(root, "dist-web") },
			entry: { type: "string" },
			development: { type: "boolean", default: false },
		},
	});
	try {
		await buildWeb({
			outDir: resolve(values.out),
			development: values.development,
			entry: values.entry && resolve(values.entry),
		});
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}
