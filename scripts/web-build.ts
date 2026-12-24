import {
	cpSync,
	constants,
	existsSync,
	mkdirSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import tailwind from "bun-plugin-tailwind";
import type { BuildConfig, BunPlugin } from "bun";
import {
	checkBuild,
	neighbourFiles,
	placeThread,
	threadSources,
} from "./web-build-files";

const root = resolve(import.meta.dir, "..");
/** Installed packages with files and threads of their own, by where they really lie. */
const carried = ["@eumenes/backdrops"].map((name) =>
	join(realpathSync(join(root, "node_modules", name)), "src"),
);
/** Where the app's own screen code lies. */
const folders = [
	...["web", "packages", "apps", "tests"].map((path) => join(root, path)),
	...carried,
];
const threadFolders = [
	...["web/src", "apps"].map((path) => join(root, path)),
	...carried,
];

const developmentTailwind: BunPlugin = {
	name: tailwind.name,
	setup(build) {
		build.onResolve(
			{ filter: /^@eumenes\/design-system\/styles$/ },
			({ kind }) =>
				kind === "import-statement"
					? { path: join(root, "web/development.css") }
					: undefined,
		);
		// Scope Tailwind's filesystem scan. It still reads the whole bundle graph and explicit @source paths.
		return tailwind.setup({
			...build,
			config: { ...build.config, root: join(root, "web") },
		});
	},
};

export type WebBuild = {
	outDir: string;
	development?: boolean;
	/** A test's own small screen in place of the app: a page, or a script that becomes fixture.js and fixture.css. */
	entry?: string;
	/** Only the managed development build writes an input list for restart reuse. */
	inputManifest?: string;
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
export async function buildWeb({
	outDir,
	development,
	entry,
	inputManifest,
}: WebBuild) {
	emptied(outDir);
	const inputs =
		development && !entry && inputManifest ? new Set<string>() : undefined;
	const recordInput =
		inputs &&
		((path: string) => {
			const local = relative(root, resolve(root, path));
			if (local.split(sep).includes("node_modules")) inputs.add(local);
		});
	const inputPlugins: BunPlugin[] = recordInput
		? [
				{
					name: "web-build-inputs",
					setup(build) {
						build.onLoad({ filter: /[/]node_modules[/]/ }, ({ path }) => {
							recordInput(path);
						});
					},
				},
			]
		: [];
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
				plugins: [
					...inputPlugins,
					neighbourFiles(outDir, folders, threads, recordInput),
				],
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
		plugins: [
			...inputPlugins,
			development && !entry ? developmentTailwind : tailwind,
			neighbourFiles(outDir, folders, threads, recordInput),
		],
	});
	const fonts = join(
		root,
		"node_modules/@excalidraw/excalidraw/dist/prod/fonts",
	);
	if (!entry) {
		const copied = { recursive: true, mode: constants.COPYFILE_FICLONE };
		cpSync(join(root, "web/public"), outDir, copied);
		// The drawing editor's fonts come from here, not from its makers' service.
		cpSync(fonts, join(outDir, "excalidraw-assets/fonts"), copied);
	}
	await checkBuild(outDir);
	if (inputs?.size && recordInput && inputManifest) {
		try {
			// These dependencies are read by the plugins or copied outside Bun.build.
			const plugin = dirname(Bun.resolveSync("bun-plugin-tailwind", root));
			const tailwindPackage = dirname(
				Bun.resolveSync(
					"tailwindcss/package.json",
					join(root, "packages/design-system"),
				),
			);
			for (const [dir, pattern] of [
				[plugin, "*"],
				[tailwindPackage, "*.css"],
				[fonts, "**/*"],
			] as const)
				for (const path of new Bun.Glob(pattern).scanSync(dir))
					recordInput(join(dir, path));
			await Bun.write(inputManifest, JSON.stringify([...inputs].sort()));
		} catch {
			// The page is valid. Without a complete input list, rebuild on the next launch.
		}
	}
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: {
			out: { type: "string", default: join(root, "dist-web") },
			entry: { type: "string" },
			development: { type: "boolean", default: false },
			"input-manifest": { type: "string" },
		},
	});
	try {
		await buildWeb({
			outDir: resolve(values.out),
			development: values.development,
			entry: values.entry && resolve(values.entry),
			inputManifest: values["input-manifest"],
		});
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}
