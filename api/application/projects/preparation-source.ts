import { realpathSync } from "node:fs";
import { sha256Hex } from "../../infrastructure/digest";
import {
	directoryBaselineDigest,
	type DirectoryBaseline,
	type EvaluationSource,
} from "../../domains/projects";
import { supervisionWorkspace } from "../work/supervision-workspace";
import { readSource } from "../web-note/source-worktree";
import {
	allowedProjectSourcePath,
	allowedSourcePath,
	git,
	resolveSourceCommit,
	sourceLines,
} from "../web-note/source-snapshot";
import { snapshotProjectDirectory } from "./directory";

export type PreparationWorkspace = {
	root: string;
	workspaceRef: string;
	directory?: true;
};
export type SourceFile = { path: string; lines: string[]; digest: string };
const supported = (path: string) =>
	allowedProjectSourcePath(path) ||
	path === ".github/workflows/verify.yml" ||
	(isLockfile(path) &&
		allowedProjectSourcePath(path.replace(/bun\.lock$/, "package.json")));
export const isLockfile = (path: string) => /(?:^|\/)bun\.lock$/.test(path);
export const isDependencyLockfile = (path: string) =>
	allowedSourcePath(
		path,
		/(?:^|\/)(?:bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/u,
	);
const evaluationPath = (path: string) =>
	supported(path) || isDependencyLockfile(path);
const entry = (path: string): boolean =>
	path === "AGENTS.md" ||
	path === "README.md" ||
	path === "package.json" ||
	path === "bun.lock" ||
	path === ".github/workflows/verify.yml";
const inventoryBytes = 4 * 1024 * 1024;

function gitPaths(root: string, args: string[], signal: AbortSignal) {
	return git(
		root,
		["-c", "core.fsmonitor=false", ...args],
		inventoryBytes,
		signal,
	).then((output) => output.toString().split("\0").filter(Boolean));
}

export function preparationBasis(
	workspace: PreparationWorkspace,
	baseline?: DirectoryBaseline,
) {
	return workspace.directory
		? directoryBaselineDigest(
				baseline ?? snapshotProjectDirectory(workspace.root),
			)
		: supervisionWorkspace(
				workspace.root,
				workspace.workspaceRef,
			).verificationFingerprint();
}

export async function preparationSource(
	workspace: PreparationWorkspace,
	signal: AbortSignal,
) {
	const root = realpathSync(workspace.root);
	if (root !== workspace.root)
		throw new Error("project_workspace_inputs_changed");
	let files: string[];
	let revision: string;
	let basis: string | undefined;
	let directory: EvaluationSource["directory"];
	let local: string[] = [];
	if (workspace.directory) {
		const baseline = snapshotProjectDirectory(root, signal);
		files = baseline.map(([file]) => file);
		basis = directoryBaselineDigest(baseline);
		revision = "directory:" + basis;
		directory = Object.fromEntries(
			baseline.filter(([path]) => evaluationPath(path)),
		);
	} else {
		revision = await resolveSourceCommit(root, signal);
		basis = preparationBasis(workspace);
		const [tracked, untracked, edited] = await Promise.all([
			gitPaths(root, ["ls-files", "-z", "--cached"], signal),
			gitPaths(
				root,
				["ls-files", "-z", "--others", "--exclude-standard"],
				signal,
			),
			gitPaths(
				root,
				[
					"diff",
					"--no-ext-diff",
					"--name-only",
					"--no-renames",
					"-z",
					revision,
					"--",
				],
				signal,
			),
		]);
		files = [...tracked, ...untracked];
		local = [
			...new Set([...edited, ...untracked].filter(evaluationPath)),
		].sort();
	}
	if (!basis) throw new Error("project_workspace_inputs_changed");
	const listed = [...new Set(files.filter(supported))].sort();
	const descriptions: Record<string, number> = Object.create(null);
	for (const path of listed) {
		const parts = path.split("/");
		const key = parts.length > 2 ? parts.slice(0, 3).join("/") : parts[0]!;
		descriptions[key] = (descriptions[key] ?? 0) + 1;
	}
	const all = new Set(listed);
	const locks = new Set(files.filter(isDependencyLockfile));
	const readLimits = new Map<string, number>();
	const snapshot = {
		revision,
		basis,
		local,
		directory,
	} satisfies EvaluationSource;
	async function changes(previous?: EvaluationSource) {
		if (!previous || previous.basis === snapshot.basis)
			return { paths: [], uncertain: false };
		if (directory && previous.directory) {
			const earlier = previous.directory;
			return {
				paths: [
					...new Set([...Object.keys(earlier), ...Object.keys(directory)]),
				].filter((path) => earlier[path] !== directory[path]),
				uncertain: false,
			};
		}
		if (
			directory ||
			previous.directory ||
			!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(previous.revision)
		)
			return { paths: [], uncertain: true };
		try {
			const committed =
				previous.revision === revision
					? []
					: await gitPaths(
							root,
							[
								"diff",
								"--no-ext-diff",
								"--name-only",
								"--no-renames",
								"-z",
								previous.revision,
								revision,
								"--",
							],
							signal,
						);
			return {
				paths: [
					...new Set(
						[...committed, ...local, ...previous.local].filter(evaluationPath),
					),
				],
				uncertain: false,
			};
		} catch {
			signal.throwIfAborted();
			return { paths: [], uncertain: true };
		}
	}
	async function read(path: string): Promise<SourceFile | null> {
		signal.throwIfAborted();
		if (!all.has(path) && !locks.has(path)) return null;
		const bytes = await readSource(root, path, (limit) =>
			readLimits.set(path, limit),
		);
		if (!bytes) return null;
		const lines =
			locks.has(path) && !isLockfile(path) ? [] : sourceLines(bytes);
		if (!lines) return null;
		return { path, lines, digest: sha256Hex(bytes) };
	}
	return {
		root,
		basis,
		revision,
		snapshot,
		changes,
		basics: listed.filter(entry),
		descriptions,
		has: (path: string) => all.has(path),
		list(prefixes: string[]) {
			return listed
				.filter((path) =>
					prefixes.some(
						(prefix) => prefix === path || path.startsWith(prefix + "/"),
					),
				)
				.slice(0, 400);
		},
		first: listed.length <= 400 ? listed : listed.filter(entry),
		compact: listed.length <= 16,
		read,
		readLimit: (path: string) => readLimits.get(path),
	};
}

export type PreparationSource = Awaited<ReturnType<typeof preparationSource>>;
export function sourceView(
	file: SourceFile,
	max = 10000,
	start = 0,
	length = 350,
) {
	const rows: Array<readonly [number, string]> = [];
	let size = 0;
	for (const [index, line] of file.lines
		.slice(start, start + length)
		.entries()) {
		size += line.length + 1;
		if (size > max) break;
		rows.push([start + index + 1, line]);
	}
	return rows;
}

export const symbolName = /^[\p{L}\p{N}_$]+(?:\.[\p{L}\p{N}_$]+)*$/u;

function symbolPattern(symbol: string) {
	return symbolName.test(symbol)
		? new RegExp(
				"(?<![\\p{L}\\p{N}_$])" +
					symbol.replaceAll("$", "\\$").replaceAll(".", "\\.") +
					"(?![\\p{L}\\p{N}_$])",
				"u",
			)
		: undefined;
}

export const symbolIn = (text: string, symbol: string) =>
	symbolPattern(symbol)?.test(text) ?? false;

export function symbolViews(file: SourceFile, symbol: string, after = 0) {
	const windows: ReturnType<typeof sourceView>[] = [];
	const pattern = symbolPattern(symbol);
	if (!pattern) return windows;
	let next = after;
	for (
		let index = after;
		index < file.lines.length && windows.length < 2;
		index++
	) {
		if (index < next || !pattern.test(file.lines[index]!)) continue;
		const start = Math.max(index - 3, after);
		const rows = sourceView(file, 2600, start, 18);
		if (rows.some(([line]) => line === index + 1)) windows.push(rows);
		next = Math.max(rows.at(-1)?.[0] ?? 0, index + 1);
	}
	return windows;
}
