import { closeSync, openSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import type { Session, TerminalsOptions } from "./types";

const MAX_CHUNK_BYTES = 1024 * 1024;
const MAX_LINE_BYTES = 512 * 1024;
const MAX_CHUNKS_PER_POLL = 8;
const INTERRUPT_PREFIX = "[Request interrupted by user";

/** Resolves the allowed parent directory for Claude Code transcript JSONL files. */
export function resolveAllowedTranscriptRoot(
	options: TerminalsOptions,
): string {
	const raw =
		options.transcriptRoot ??
		(process.env.CLAUDE_CONFIG_DIR
			? join(process.env.CLAUDE_CONFIG_DIR, "projects")
			: join(homedir(), ".claude", "projects"));
	try {
		return realpathSync(raw);
	} catch {
		return resolve(raw);
	}
}

/** Ensures `rawPath` resolves physically to a regular file under `allowedRoot`. */
export function validateTranscriptPath(
	rawPath: string | undefined,
	allowedRoot: string,
): string | null {
	if (!rawPath || !isAbsolute(rawPath)) return null;
	let realRoot: string;
	try {
		realRoot = realpathSync(allowedRoot);
	} catch {
		realRoot = resolve(allowedRoot);
	}
	try {
		const realFile = realpathSync(rawPath);
		const prefix = realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`;
		if (!realFile.startsWith(prefix)) return null;
		if (!statSync(realFile).isFile()) return null;
		return realFile;
	} catch {
		return null;
	}
}

/** Returns current byte length for initial transcript offset on `SessionStart`. */
export function initialTranscriptOffset(
	rawPath: string,
	allowedRoot: string,
): number {
	const valid = validateTranscriptPath(rawPath, allowedRoot);
	if (!valid) return 0;
	try {
		return statSync(valid).size;
	} catch {
		return 0;
	}
}

function isMatchingInterruptLine(
	line: string,
	hookSessionId: string,
	expectedPromptId?: string,
): boolean {
	if (line.length === 0 || line.length > MAX_LINE_BYTES) return false;
	if (!line.includes(INTERRUPT_PREFIX)) return false;
	let parsed: unknown;
	try {
		parsed = JSON.parse(line);
	} catch {
		return false;
	}
	if (typeof parsed !== "object" || parsed === null) return false;
	const obj = parsed as Record<string, unknown>;
	if (obj.type !== "user") return false;
	const sid =
		typeof obj.sessionId === "string"
			? obj.sessionId
			: typeof obj.session_id === "string"
				? obj.session_id
				: undefined;
	if (sid !== hookSessionId) return false;
	if (
		expectedPromptId &&
		typeof obj.promptId === "string" &&
		obj.promptId !== expectedPromptId
	)
		return false;
	if (
		obj.rowSource !== "harness" &&
		typeof obj.interruptedMessageId !== "string"
	)
		return false;
	const message = obj.message as Record<string, unknown> | undefined;
	const content = message?.content;
	if (!Array.isArray(content)) return false;
	return content.some(
		(item) =>
			typeof item === "object" &&
			item !== null &&
			(item as Record<string, unknown>).type === "text" &&
			typeof (item as Record<string, unknown>).text === "string" &&
			((item as Record<string, unknown>).text as string).startsWith(
				INTERRUPT_PREFIX,
			),
	);
}

/** Reads newly appended JSONL chunks after `transcriptOffset` to detect Esc interrupts. */
export function checkTranscriptInterrupt(
	session: Pick<
		Session,
		"transcriptPath" | "transcriptOffset" | "hookSessionId"
	>,
	allowedRoot: string,
	expectedPromptId?: string,
): { interrupted: boolean; nextOffset: number } {
	let offset = session.transcriptOffset ?? 0;
	if (!session.transcriptPath || !session.hookSessionId)
		return { interrupted: false, nextOffset: offset };
	const validPath = validateTranscriptPath(session.transcriptPath, allowedRoot);
	if (!validPath) return { interrupted: false, nextOffset: offset };
	let size: number;
	try {
		size = statSync(validPath).size;
	} catch {
		return { interrupted: false, nextOffset: offset };
	}
	if (offset > size) offset = 0;
	if (size <= offset) return { interrupted: false, nextOffset: offset };

	let fd: number;
	try {
		fd = openSync(validPath, "r");
	} catch {
		return { interrupted: false, nextOffset: offset };
	}
	try {
		let cursor = offset;
		for (
			let chunkIdx = 0;
			chunkIdx < MAX_CHUNKS_PER_POLL && cursor < size;
			chunkIdx++
		) {
			const toRead = Math.min(MAX_CHUNK_BYTES, size - cursor);
			const buf = Buffer.allocUnsafe(toRead);
			const bytesRead = readSync(fd, buf, 0, toRead, cursor);
			if (bytesRead <= 0) break;
			const lastNewline = buf.lastIndexOf(0x0a, bytesRead - 1);
			if (lastNewline < 0) {
				if (bytesRead === MAX_CHUNK_BYTES) {
					cursor += bytesRead;
					continue;
				}
				break;
			}
			const completeSlice = buf.subarray(0, lastNewline + 1).toString("utf8");
			cursor += lastNewline + 1;
			for (const line of completeSlice.split("\n")) {
				if (
					isMatchingInterruptLine(line, session.hookSessionId, expectedPromptId)
				) {
					return { interrupted: true, nextOffset: cursor };
				}
			}
		}
		return { interrupted: false, nextOffset: cursor };
	} finally {
		closeSync(fd);
	}
}
