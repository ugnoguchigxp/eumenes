import { dirname, join, relative } from "node:path/posix";
import {
	publicTechnologies,
	publicVersionPattern,
} from "./public-research-topics";
import {
	isLockfile,
	type PreparationSource,
	type SourceFile,
} from "./preparation-source";

type Manifest = {
	name?: string;
	packageManager?: string;
	engines?: Record<string, string>;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
};
type BunLock = {
	workspaces?: Record<string, Manifest>;
	packages?: Record<string, unknown>;
};

function ancestors(path: string) {
	const dirs = [dirname(path)];
	while (dirs.at(-1) !== ".") dirs.push(dirname(dirs.at(-1)!));
	return dirs;
}

export function packageSources(source: PreparationSource, selected: string[]) {
	const manifests = new Set<string>();
	const metadata = new Set<string>();
	for (const path of selected.filter((path) => !source.basics.includes(path))) {
		const manifest = ancestors(path)
			.map((dir) => join(dir, "package.json"))
			.find(source.has);
		if (manifest) manifests.add(manifest);
	}
	if (!manifests.size && source.has("package.json"))
		manifests.add("package.json");
	for (const manifest of [...manifests, "package.json"]) {
		metadata.add(manifest);
		const lock = ancestors(manifest)
			.map((dir) => join(dir, "bun.lock"))
			.find(source.has);
		if (lock) metadata.add(lock);
	}
	return {
		manifests: [...manifests],
		metadata: [...metadata].filter(source.has),
	};
}

function parse<T>(file: SourceFile | undefined): T | undefined {
	try {
		return file ? (Bun.JSONC.parse(file.lines.join("\n")) as T) : undefined;
	} catch {
		return undefined;
	}
}

const exact = (value: unknown) =>
	typeof value === "string" && publicVersionPattern.test(value)
		? value
		: undefined;

const declared = (manifest: Manifest | undefined, name: string) =>
	manifest?.optionalDependencies?.[name] ??
	manifest?.dependencies?.[name] ??
	manifest?.devDependencies?.[name];

function bunVersion(manifest: Manifest | undefined) {
	const manager = manifest?.packageManager;
	if (typeof manager === "string")
		return exact(manager.match(/^bun@(.+)$/)?.[1]);
	return exact(manifest?.engines?.bun);
}

function resolvedDependency(
	name: string,
	range: string,
	manifest: Manifest,
	workspace: string,
	lock: BunLock | undefined,
) {
	if (!lock) return exact(range);
	if (declared(lock.workspaces?.[workspace], name) !== range) return undefined;
	// Only registry version ranges can establish the supported package here.
	if (!/^[0-9xXv.*^~<>=|\s-]+$/u.test(range) || !/[0-9xX*]/u.test(range))
		return undefined;
	const override =
		workspace && manifest.name
			? lock.packages?.[manifest.name + "/" + name]
			: undefined;
	const entry = override ?? lock.packages?.[name];
	const locator = Array.isArray(entry) ? entry[0] : undefined;
	const version =
		typeof locator === "string" && locator.startsWith(name + "@")
			? exact(locator.slice(name.length + 1))
			: undefined;
	return version && Bun.semver.satisfies(version, range) ? version : undefined;
}

export function publicVersions(
	files: ReadonlyMap<string, SourceFile>,
	manifests: string[],
	metadata: readonly string[] = [...files.keys()],
) {
	const root = parse<Manifest>(files.get("package.json"));
	const versions = new Map<string, Set<string | undefined>>();
	const locks = new Map(
		metadata
			.filter(isLockfile)
			.map((path) => [path, parse<BunLock>(files.get(path))]),
	);
	for (const path of manifests) {
		const manifest = parse<Manifest>(files.get(path));
		if (!manifest) continue;
		const lockPath = ancestors(path)
			.map((dir) => join(dir, "bun.lock"))
			.find((path) => locks.has(path));
		const workspace = lockPath
			? relative(dirname(lockPath), dirname(path))
			: "";
		for (const name of Object.keys(publicTechnologies)) {
			const range = declared(manifest, name);
			const picks = versions.get(name) ?? new Set<string | undefined>();
			if (name === "bun")
				picks.add(
					bunVersion(
						manifest.packageManager || manifest.engines?.bun ? manifest : root,
					),
				);
			else if (name === "node")
				picks.add(exact(manifest.engines?.node ?? root?.engines?.node));
			else if (typeof range === "string") {
				const lock = lockPath ? locks.get(lockPath) : undefined;
				picks.add(
					lockPath && !lock
						? undefined
						: resolvedDependency(name, range, manifest, workspace, lock),
				);
			} else continue;
			versions.set(name, picks);
		}
	}
	return Object.fromEntries(
		[...versions].flatMap(([name, picks]) => {
			const version = picks.values().next().value;
			return picks.size === 1 && version ? [[name, version]] : [];
		}),
	) as Record<string, string>;
}
