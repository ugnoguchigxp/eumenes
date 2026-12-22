import { realpathSync } from "node:fs";
import { sha256Hex } from "../../infrastructure/digest";
import {
	directoryBaselineDigest,
	type DirectoryBaseline,
} from "../../domains/projects";
import { supervisionWorkspace } from "../work/supervision-workspace";
import { readSource } from "../web-note/source-worktree";
import {
	allowedProjectSourcePath,
	git,
	maxFiles,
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
	path === "bun.lock";
const entry = (path: string) =>
	path === "AGENTS.md" ||
	path === "README.md" ||
	path === "package.json" ||
	path === "bun.lock" ||
	path === ".github/workflows/verify.yml";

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
	if (workspace.directory) {
		const baseline = snapshotProjectDirectory(root, signal);
		files = baseline.map(([file]) => file);
		basis = directoryBaselineDigest(baseline);
		revision = "directory:" + basis;
	} else {
		revision = await resolveSourceCommit(root, signal);
		basis = preparationBasis(workspace);
		files = (
			await git(
				root,
				[
					"-c",
					"core.fsmonitor=false",
					"ls-files",
					"-z",
					"--cached",
					"--others",
					"--exclude-standard",
				],
				4 * 1024 * 1024,
				signal,
			)
		)
			.toString()
			.split("\0");
	}
	if (!basis) throw new Error("project_workspace_inputs_changed");
	const listed = [...new Set(files.filter(supported))].sort();
	if (listed.length > maxFiles) throw new Error("inspect_source_limit");
	const descriptions: Record<string, number> = Object.create(null);
	for (const path of listed) {
		const parts = path.split("/");
		const key = parts.length > 2 ? parts.slice(0, 3).join("/") : parts[0]!;
		descriptions[key] = (descriptions[key] ?? 0) + 1;
	}
	const all = new Set(listed);
	async function read(path: string): Promise<SourceFile | null> {
		signal.throwIfAborted();
		if (!all.has(path)) return null;
		const bytes = await readSource(root, path);
		if (!bytes) return null;
		const lines = sourceLines(bytes);
		if (!lines) return null;
		return { path, lines, digest: sha256Hex(bytes) };
	}
	return {
		root,
		basis,
		revision,
		basics: listed.filter(entry),
		descriptions,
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
	};
}

export type PreparationSource = Awaited<ReturnType<typeof preparationSource>>;
export function sourceView(file: SourceFile, max = 10000) {
	const rows: Array<readonly [number, string]> = [];
	let size = 0;
	for (const [index, line] of file.lines.slice(0, 350).entries()) {
		size += line.length + 1;
		if (size > max) break;
		rows.push([index + 1, line]);
	}
	return rows;
}
