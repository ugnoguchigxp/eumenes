import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ScopeRef } from "eumenes-world-model";
import { createFileExclusive } from "../../../infrastructure/atomic-file";
import { sha256Hex } from "../../../infrastructure/digest";

type Guard = { kind: "separate" | "stop" | "fact" | "source"; ref: string };

/** Owner decisions are durable independently of SQLite backups, and contain no source text. */
export function createConsolidationGuards(directory: string) {
	let entries: Set<string> | undefined;
	function known() {
		if (!entries) {
			let names: string[];
			try {
				names = readdirSync(directory);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
				names = [];
			}
			const recovered = new Set<string>();
			for (const name of names.filter((name) => /^[a-f0-9]{64}$/.test(name))) {
				const content = readFileSync(join(directory, name), "utf8");
				if (sha256Hex(content) !== name)
					throw new Error("consolidation_guard_corrupt");
				for (const value of JSON.parse(content) as string[])
					recovered.add(value);
			}
			entries = recovered;
		}
		return entries;
	}
	const key = (scope: ScopeRef, kind: Guard["kind"], ref: string) =>
		sha256Hex(JSON.stringify([1, kind, scope.principal, scope.scopeKey, ref]));
	return {
		hasRecords: () => known().size > 0,
		has(scope: ScopeRef, kind: Guard["kind"], ref: string) {
			return known().has(key(scope, kind, ref));
		},
		record(scope: ScopeRef, records: readonly Guard[]) {
			const keys = records
				.map(({ kind, ref }) => key(scope, kind, ref))
				.filter((name) => !known().has(name));
			if (!keys.length) return;
			const content = JSON.stringify(keys.sort());
			mkdirSync(directory, { recursive: true, mode: 0o700 });
			createFileExclusive(join(directory, sha256Hex(content)), content);
			for (const name of keys) known().add(name);
		},
	};
}
