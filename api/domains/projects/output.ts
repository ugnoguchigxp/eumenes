import { stripVTControlCharacters } from "node:util";

const defaultLimit = 512 * 1024;
const defaultIdle = 5 * 60_000;
export type OutputFrame =
	| { type: "open"; epoch: string; sequence: number; gap: boolean }
	| { type: "line"; epoch: string; sequence: number; text: string }
	| { type: "ended" };
type Line = Extract<OutputFrame, { type: "line" }>;
export type Cursor = { epoch: string; sequence: number };
type Entry = {
	epoch: string;
	sequence: number;
	bytes: number;
	lines: Array<{ line: Line; bytes: number }>;
	listeners: Set<(frame: OutputFrame) => void>;
	timer?: ReturnType<typeof setTimeout>;
};

function displayText(raw: string) {
	return Array.from(stripVTControlCharacters(raw))
		.filter((char) => {
			const code = char.codePointAt(0)!;
			return (
				code === 9 || code === 10 || (code >= 32 && (code < 127 || code > 159))
			);
		})
		.join("")
		.replace(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
			"[非表示]",
		)
		.replace(/\b(Bearer|Basic)\s+[^\s,;"']+/giu, "$1 [非表示]")
		.replace(
			/(\b(?:password|passwd|[\w-]*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|credential|secret))\b["']?\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;]+)/giu,
			"$1[非表示]",
		)
		.replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:)[^\s/@]+@/giu, "$1[非表示]@");
}

/** Receives display-safe text from a managed runner. No subscription survives release. */
export function createProjectOutput(limit = defaultLimit, idle = defaultIdle) {
	const entries = new Map<string, Entry>();
	const expired = new Set<string>();
	function drop(id: string, dueToInactivity = false) {
		const entry = entries.get(id);
		if (dueToInactivity && entry?.sequence) expired.add(id);
		else if (!dueToInactivity) expired.delete(id);
		if (!entry) return;
		entries.delete(id);
		clearTimeout(entry.timer);
		entry.lines.length = 0;
		for (const listen of entry.listeners) listen({ type: "ended" });
		entry.listeners.clear();
	}
	function hold(id: string, entry: Entry) {
		clearTimeout(entry.timer);
		if (!entry.listeners.size) {
			entry.timer = setTimeout(() => drop(id, true), idle);
			entry.timer.unref?.();
		}
	}
	function get(id: string) {
		let entry = entries.get(id);
		if (!entry) {
			entry = {
				epoch: crypto.randomUUID(),
				sequence: 0,
				bytes: 0,
				lines: [],
				listeners: new Set(),
			};
			entries.set(id, entry);
			hold(id, entry);
		}
		return entry;
	}
	return {
		push(id: string, safeText: string) {
			const entry = get(id);
			const text = displayText(safeText);
			const line: Line = {
				type: "line",
				epoch: entry.epoch,
				sequence: ++entry.sequence,
				text,
			};
			const bytes = Buffer.byteLength(JSON.stringify(line));
			while (entry.lines.length && entry.bytes + bytes > limit)
				entry.bytes -= entry.lines.shift()!.bytes;
			if (bytes > limit) {
				for (const listen of entry.listeners)
					listen({
						type: "open",
						epoch: entry.epoch,
						sequence: entry.sequence,
						gap: true,
					});
				return;
			}
			entry.lines.push({ line, bytes });
			entry.bytes += bytes;
			for (const listen of entry.listeners) listen(line);
		},
		subscribe(
			id: string,
			cursor: Cursor | null,
			listen: (frame: OutputFrame) => void,
		) {
			const entry = get(id);
			clearTimeout(entry.timer);
			entry.listeners.add(listen);
			const oldest = entry.lines[0]?.line.sequence ?? entry.sequence + 1;
			const sequence = cursor?.epoch === entry.epoch ? cursor.sequence : 0;
			const gap =
				(cursor === null && expired.has(id)) ||
				(cursor !== null && cursor.epoch !== entry.epoch) ||
				sequence < oldest - 1 ||
				sequence > entry.sequence;
			const from = gap ? oldest - 1 : sequence;
			listen({ type: "open", epoch: entry.epoch, sequence: from, gap });
			for (const { line } of entry.lines)
				if (line.sequence > from) listen(line);
			return () => {
				entry.listeners.delete(listen);
				if (entries.get(id) === entry && !entry.listeners.size) hold(id, entry);
			};
		},
		drop,
	};
}
