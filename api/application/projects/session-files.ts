import {
	closeSync,
	constants,
	lstatSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { sha256Hex } from "../../infrastructure/digest";
import { supervisedTools } from "../../../packages/coding-runner/src/claude-supervised-tools";
import type { ClaudeEvidence } from "../../../packages/coding-runner/src/claude-contracts";
import { projectDirectoryPath } from "./directory";
import type { ProjectSessionTool } from "./session-process";

type Scope = ReturnType<typeof supervisedTools>;
type Request = NonNullable<ReturnType<Scope["toolRequest"]>>;
export type TurnEvidence = Omit<ClaudeEvidence, "ref" | "executionId">;
function pathIn(root: string, value: unknown) {
	if (typeof value !== "string") return null;
	const target = resolve(root, value);
	if (!projectDirectoryPath(relative(root, target))) return null;
	try {
		const file = lstatSync(target, { throwIfNoEntry: false });
		if (file) {
			if (
				!file.isFile() ||
				file.nlink !== 1 ||
				file.size > 512 * 1024 ||
				realpathSync(target) !== target
			)
				return null;
		} else if (realpathSync(dirname(target)) !== dirname(target)) return null;
		return target;
	} catch {
		return null;
	}
}

function readText(path: string) {
	const fd = openSync(
		path,
		constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
	);
	try {
		return readFileSync(fd, "utf8");
	} finally {
		closeSync(fd);
	}
}

function applyFile(path: string, before: string | undefined, next: string) {
	const parent = dirname(path);
	const file = lstatSync(path, { throwIfNoEntry: false });
	const temporary = resolve(parent, ".eumenes-edit-" + crypto.randomUUID());
	try {
		if (file?.nlink === 1 && realpathSync(path) !== path) return false;
		if (
			before !== undefined
				? !file?.isFile() || file.nlink !== 1 || readText(path) !== before
				: !!file
		)
			return false;
		writeFileSync(temporary, next, {
			flag: "wx",
			mode: file ? file.mode & 0o777 : 0o600,
		});
		const fresh = lstatSync(path, { throwIfNoEntry: false });
		if (
			realpathSync(parent) !== parent ||
			(before !== undefined
				? !fresh || fresh.ino !== file?.ino || fresh.ctimeMs !== file.ctimeMs
				: !!fresh)
		)
			return false;
		renameSync(temporary, path);
		return true;
	} finally {
		rmSync(temporary, { force: true });
	}
}

const names: Record<string, string> = {
	read_source: "Read",
	edit_source: "Edit",
	write_source: "Write",
};
const ref = (args: Record<string, unknown>) =>
	typeof args.file_path === "string" ? args.file_path : args.path;
const readLimit = 160;
const readOffset = (value: unknown) =>
	typeof value === "number" && Number.isSafeInteger(value) && value > 0
		? value
		: 1;

function readWindow(content: string, offset: number) {
	const lines = content.split("\n");
	const excerpt = lines.slice(offset - 1, offset + readLimit - 1).join("\n");
	const text = excerpt.slice(0, 24000);
	const last =
		offset + text.split("\n").length - (text.length === excerpt.length ? 1 : 2);
	return { text, end: offset <= lines.length ? last : offset - 1 };
}

export function projectPlanningFiles(
	root: string,
	files: ReadonlyMap<string, string>,
	authorized: () => boolean,
) {
	const opened = new Map<string, Array<{ start: number; end: number }>>();
	const reads = new Map<string, { path: string; start: number; end: number }>();
	function record(path: string, start: number, end: number) {
		const records = opened.get(path) ?? [];
		records.push({ start, end });
		opened.set(path, records);
	}
	const allow = (value: unknown) => {
		if (!authorized()) return null;
		const path = pathIn(root, value);
		if (!path) return null;
		const digest = files.get(relative(root, path));
		if (!digest) return null;
		const bytes = readFileSync(path);
		return sha256Hex(bytes) === digest
			? { path, content: bytes.toString("utf8") }
			: null;
	};
	const tools: ProjectSessionTool = {
		request(id, tool, args) {
			if (tool !== "Read") return;
			try {
				const file = allow(ref(args));
				if (!file) return;
				const start = readOffset(args.offset);
				reads.set(id, {
					path: file.path,
					start,
					end: readWindow(file.content, start).end,
				});
				return {
					file_path: file.path,
					limit: readLimit,
					...(start > 1 && { offset: start }),
				};
			} catch {
				return;
			}
		},
		finished(id, success) {
			const file = reads.get(id);
			reads.delete(id);
			if (success && file) record(file.path, file.start, file.end);
		},
		call(tool, args) {
			if (
				tool !== "read_source" ||
				typeof args.path !== "string" ||
				isAbsolute(args.path)
			)
				return null;
			try {
				const file = allow(args.path);
				if (!file) return null;
				const start = readOffset(args.offset);
				const { text, end } = readWindow(file.content, start);
				if (end < start) return null;
				record(file.path, start, end);
				return text;
			} catch {
				return null;
			}
		},
	};
	return {
		tools,
		covered(path: string, start: number, end: number) {
			return (
				opened
					.get(resolve(root, path))
					?.some((read) => read.start <= start && read.end >= end) ?? false
			);
		},
	};
}

export function projectWorkingFiles(
	root: string,
	scope: Scope,
	authorized: () => boolean,
	evidence: (fact: TurnEvidence) => void,
) {
	const operations = new Map<string, Request>();
	const touched = new Set<string>();
	function request(id: string, tool: string, args: Record<string, unknown>) {
		if (
			!authorized() ||
			!["Read", "Edit", "Write"].includes(tool) ||
			operations.size
		)
			return;
		const path = pathIn(root, ref(args));
		if (!path) return;
		const allowed = tool === "Read" ? scope.readablePaths : scope.writablePaths;
		if (!allowed.includes(path)) return;
		const base = { file_path: path };
		let input: Record<string, unknown>;
		if (tool === "Read") {
			input = {
				...base,
				limit: readLimit,
				...(readOffset(args.offset) > 1 && { offset: readOffset(args.offset) }),
			};
		} else if (tool === "Edit") {
			if (
				typeof args.old_string !== "string" ||
				!args.old_string ||
				typeof args.new_string !== "string" ||
				args.new_string.length > 512 * 1024
			)
				return;
			const content = readText(path);
			if (content.split(args.old_string).length !== 2) return;
			input = {
				...base,
				old_string: args.old_string,
				new_string: args.new_string,
			};
		} else {
			if (
				typeof args.content !== "string" ||
				args.content.length > 512 * 1024 ||
				lstatSync(path, { throwIfNoEntry: false })
			)
				return;
			input = { ...base, content: args.content };
		}
		const operation = scope.toolRequest(tool, input);
		if (!operation || !authorized()) return;
		operations.set(id, operation);
		return operation.input;
	}
	function finished(id: string, success: boolean) {
		const operation = operations.get(id);
		operations.delete(id);
		if (!operation) return;
		if (operation.fact.kind === "edit" && operation.fact.path)
			touched.add(operation.fact.path);
		if (!authorized()) return;
		const fact = scope.toolEvidence(operation, {}, success);
		if (fact) evidence(fact);
	}
	const tools: ProjectSessionTool = {
		request(id, tool, args) {
			try {
				return request(id, tool, args);
			} catch {
				return;
			}
		},
		finished,
		call(tool, args) {
			const id = crypto.randomUUID();
			if (typeof args.path !== "string" || isAbsolute(args.path)) return null;
			let ok = false;
			try {
				const input = request(id, names[tool] ?? "", args);
				if (!input || typeof input.file_path !== "string") return null;
				const path = input.file_path;
				if (tool === "read_source") {
					const text = readText(path);
					ok = true;
					const offset = readOffset(args.offset);
					return offset === 1
						? text.slice(0, 24000)
						: readWindow(text, offset).text;
				}
				const before = tool === "edit_source" ? readText(path) : undefined;
				const next =
					before === undefined
						? String(input.content)
						: before.replace(String(input.old_string), () =>
								String(input.new_string),
							);
				if (!authorized()) return null;
				ok = applyFile(path, before, next);
				return ok ? "File change applied" : null;
			} catch {
				return null;
			} finally {
				finished(id, ok);
			}
		},
	};
	return { tools, touched, pending: () => operations.size };
}
