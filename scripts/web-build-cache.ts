import {
	lstatSync,
	readFileSync,
	readdirSync,
	readlinkSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

const cacheFile = ".completed-builds.json";
const buildName = /^(?:\d+|[a-f\d-]{36})$/;

export function readWebBuildInputs(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return;
	if (
		!value.every(
			(path) =>
				typeof path === "string" &&
				!isAbsolute(path) &&
				!path.split(sep).includes("..") &&
				path.split(sep).includes("node_modules"),
		)
	)
		return;
	return value;
}

export function webBuildRevision(
	root: string,
	installed: readonly string[] = [],
	startedAt?: number,
) {
	try {
		root = realpathSync(root);
		const listed = Bun.spawnSync(
			[
				"git",
				"ls-files",
				"--cached",
				"--others",
				"--exclude-standard",
				"-z",
				"--",
				"api",
				"client",
				"apps",
				"packages",
				"vendor",
				".s11tnext",
				"scripts/web-build.ts",
				"scripts/web-build-files.ts",
				"package.json",
				"bun.lock",
				"bunfig.toml",
				"tsconfig.json",
				".gitignore",
			],
			{ cwd: root, stdout: "pipe", stderr: "ignore" },
		);
		if (!listed.success) return;
		const files = new Set(listed.stdout.toString().split("\0").filter(Boolean));
		// Tailwind scans these source roots, and web/public is copied even for files ignored by Git.
		for (const source of ["web", "packages/design-system/src"]) {
			if (!lstatSync(join(root, source), { throwIfNoEntry: false })) continue;
			files.add(source);
			for (const path of new Bun.Glob("**/*").scanSync({
				cwd: join(root, source),
				dot: true,
				onlyFiles: false,
			}))
				if (!path.split(sep).includes("node_modules"))
					files.add(join(source, path));
		}
		const paths = new Set(files);
		const packageDirs = new Set<string>();
		for (const file of installed) {
			const path = realpathSync(join(root, file));
			if (!path.startsWith(root + sep)) return;
			paths.add(file);
			paths.add(path.slice(root.length + 1));
			for (
				let dir = dirname(file);
				dir !== "." && !packageDirs.has(dir);
				dir = dirname(dir)
			)
				packageDirs.add(dir);
		}
		for (const dir of packageDirs) {
			// The installation roots contain the build output cache. Ignore only its directory entry.
			if (basename(dir) === "node_modules" && !dir.includes("/.bun/")) {
				for (const name of readdirSync(join(root, dir)))
					if (name !== ".cache") paths.add(join(dir, name));
			} else {
				paths.add(dir);
				paths.add(join(dir, "package.json"));
			}
		}
		// Catch edits that occur while the candidate is built, including added/deleted sources.
		for (const file of files)
			for (
				let dir = dirname(file);
				dir !== "." && !paths.has(dir);
				dir = dirname(dir)
			)
				paths.add(dir);
		const stamp = new Bun.CryptoHasher("sha256");
		stamp.update(JSON.stringify([root, Bun.revision]));
		const limit =
			startedAt === undefined
				? undefined
				: BigInt(Math.floor(startedAt)) * 1_000_000n;
		for (const path of [...paths].sort()) {
			const at = resolve(root, path);
			const stat = lstatSync(at, { bigint: true, throwIfNoEntry: false });
			if (
				stat?.isSymbolicLink() &&
				!resolve(dirname(at), readlinkSync(at)).startsWith(root + sep)
			)
				return;
			if (stat && limit !== undefined && stat.ctimeNs >= limit) return;
			stamp.update(
				JSON.stringify([
					path,
					stat &&
						`${stat.dev},${stat.ino},${stat.mode},${stat.size},${stat.mtimeNs},${stat.ctimeNs}`,
				]),
			);
		}
		return stamp.digest("hex");
	} catch {
		return;
	}
}

export function readWebBuildCache(base: string) {
	try {
		const record = JSON.parse(readFileSync(join(base, cacheFile), "utf8"));
		const names = record?.folders;
		if (
			(record?.revision !== null && typeof record?.revision !== "string") ||
			!Array.isArray(names) ||
			names.length < 1 ||
			names.length > 2 ||
			!names.every((name) => typeof name === "string" && buildName.test(name))
		)
			return;
		const folders = names.map((name) => join(base, name));
		if (!folders.every((folder) => lstatSync(folder).isDirectory())) return;
		if (!lstatSync(join(folders[0]!, "index.html")).isFile()) return;
		const inputs = readWebBuildInputs(record.inputs);
		return {
			revision: inputs ? (record.revision as string | null) : null,
			inputs: inputs ?? [],
			folders,
		};
	} catch {
		return;
	}
}

export function pruneWebBuildCache(base: string, keep: readonly string[]) {
	for (const name of readdirSync(base)) {
		const path = join(base, name);
		if (buildName.test(name) && !keep.includes(path))
			rmSync(path, { recursive: true, force: true });
	}
}

export function saveWebBuildCache(
	base: string,
	folders: readonly string[],
	revision: string | null,
	inputs: readonly string[],
) {
	const pending = join(base, `${cacheFile}.${crypto.randomUUID()}`);
	try {
		writeFileSync(
			pending,
			JSON.stringify({
				revision,
				inputs,
				folders: folders.map((folder) => basename(folder)),
			}),
		);
		renameSync(pending, join(base, cacheFile));
	} finally {
		rmSync(pending, { force: true });
	}
}
