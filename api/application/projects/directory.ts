import {
	type BigIntStats,
	closeSync,
	constants,
	fstatSync,
	lstatSync,
	openSync,
	opendirSync,
	readSync,
	realpathSync,
} from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { SENSITIVE_FILE_GLOBS } from "../../../packages/coding-runner/src/sdk-sensitive-files";
import {
	directoryBaselineDigest,
	type DirectoryBaseline,
} from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";

const sensitive = SENSITIVE_FILE_GLOBS.map((pattern) => new Bun.Glob(pattern));
const excluded = new Set(["node_modules", "dist", ".DS_Store"]);
const maxEntries = 4096;
const maxBytes = 32 * 1024 * 1024;
const unavailable = () => new Error("project_directory_unavailable");

export function projectDirectoryPath(path: string) {
	return (
		!isAbsolute(path) &&
		!path.includes("\\") &&
		path
			.split("/")
			.every(
				(part) =>
					part &&
					part !== "." &&
					part !== ".." &&
					part.toLowerCase() !== ".git" &&
					!excluded.has(part),
			) &&
		!sensitive.some((pattern) => pattern.match(path.toLowerCase()))
	);
}

// Use the same per-file encoding as the runner's edit evidence.
export function directoryFileDigest(path: string, content?: Uint8Array) {
	return sha256Hex(
		JSON.stringify([[path, content ? sha256Hex(content) : "missing"]]),
	);
}

export const directoryRevision = (digest: string) => `directory:${digest}`;

export function directoryMatches(
	root: string,
	baseline: DirectoryBaseline,
	digest: string,
	edits: readonly { path: string; digest: string; targetRevision: string }[],
	signal: AbortSignal,
) {
	if (directoryBaselineDigest(baseline) !== digest) return false;
	const expected = new Map(baseline);
	for (const edit of edits) {
		if (edit.targetRevision !== directoryRevision(digest)) continue;
		const path = relative(root, edit.path);
		if (!projectDirectoryPath(path)) return false;
		if (edit.digest === directoryFileDigest(edit.path)) expected.delete(path);
		else expected.set(path, edit.digest);
	}
	const actual = snapshotProjectDirectory(root, signal);
	return (
		actual.length === expected.size &&
		actual.every(([path, file]) => expected.get(path) === file)
	);
}

function sameEntry(before: BigIntStats, after: BigIntStats) {
	return (
		before.dev === after.dev &&
		before.ino === after.ino &&
		before.mode === after.mode &&
		before.nlink === after.nlink &&
		before.size === after.size &&
		before.mtimeNs === after.mtimeNs &&
		before.ctimeNs === after.ctimeNs
	);
}

function readEntry(path: string, stat: BigIntStats) {
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		if (
			!sameEntry(stat, fstatSync(fd, { bigint: true })) ||
			realpathSync(path) !== path
		)
			throw unavailable();
		const bytes = Buffer.alloc(Number(stat.size));
		for (let offset = 0; offset < bytes.length;) {
			const count = readSync(fd, bytes, offset, bytes.length - offset, null);
			if (!count) throw unavailable();
			offset += count;
		}
		if (
			!sameEntry(stat, lstatSync(path, { bigint: true })) ||
			realpathSync(path) !== path
		)
			throw unavailable();
		return bytes;
	} finally {
		closeSync(fd);
	}
}

export function snapshotProjectDirectory(
	root: string,
	signal?: AbortSignal,
	visitSource?: (path: string, bytes: Buffer) => void,
): DirectoryBaseline {
	const files: DirectoryBaseline = [];
	let entries = 0;
	let bytes = 0;
	function scan(
		path: string,
		relative: string,
		stat: BigIntStats,
		depth: number,
	) {
		signal?.throwIfAborted();
		if (depth > 64) throw unavailable();
		if (stat.isDirectory()) {
			if (realpathSync(path) !== path) throw unavailable();
			const directory = opendirSync(path);
			try {
				for (
					let entry = directory.readSync();
					entry;
					entry = directory.readSync()
				) {
					if (++entries > maxEntries) throw unavailable();
					const child = relative ? `${relative}/${entry.name}` : entry.name;
					if (entry.name.toLowerCase() === ".git") throw unavailable();
					if (!projectDirectoryPath(child)) continue;
					const target = join(path, entry.name);
					scan(target, child, lstatSync(target, { bigint: true }), depth + 1);
				}
			} finally {
				directory.closeSync();
			}
			if (!sameEntry(stat, lstatSync(path, { bigint: true })))
				throw unavailable();
			return;
		}
		if (!stat.isFile() || stat.nlink !== 1n) throw unavailable();
		bytes += Number(stat.size);
		if (bytes > maxBytes) throw unavailable();
		const content = readEntry(path, stat);
		files.push([relative, directoryFileDigest(path, content)]);
		visitSource?.(relative, content);
	}
	const stat = lstatSync(root, { bigint: true });
	if (!stat.isDirectory()) throw unavailable();
	scan(root, "", stat, 0);
	return files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
