import { objectRecognitionBuiltins } from "../builtin/object-recognition";
import { excalidrawBuiltins } from "../builtin/excalidraw";
import { imageBuiltins } from "../builtin/image";
import { musicBuiltins } from "../builtin/music";
import type { Database } from "bun:sqlite";
import { hash, validators, type Definition } from "../contracts";
import { builtins } from "../builtin/web-research";
import { dotsBuiltins } from "../builtin/dots";
import { historyBuiltins } from "../builtin/history";
import { timerBuiltins } from "../builtin/timers";
import { toolchainBuiltins } from "../builtin/toolchains";
import { resourceKindBuiltins } from "../builtin/resource-kinds";
import { resourceReadBuiltins } from "../builtin/resource-read";
import { getLogger } from "../../../infrastructure/logger";
import { zSchema } from "./schema";

function selectedBuiltins(backends: Set<string>): Definition[] {
	const list: Definition[] = [
		...resourceKindBuiltins,
		...resourceReadBuiltins,
		...builtins.filter((d) => !d.backend || backends.has(d.backend)),
	];
	if (backends.has("excalidraw")) list.push(...excalidrawBuiltins);
	if (backends.has("object-recognition"))
		list.push(...objectRecognitionBuiltins);
	if (backends.has("image")) list.push(...imageBuiltins);
	if (backends.has("music")) list.push(...musicBuiltins);
	if (backends.has("dots")) list.push(...dotsBuiltins);
	if (backends.has("history")) list.push(...historyBuiltins);
	if (backends.has("timer")) list.push(...timerBuiltins);
	return list;
}

function definitionDigest(d: Definition): string | null {
	if (d.schemaKey) {
		if (!validators[d.schemaKey]) return null;
		const actual = hash(zSchema(d.schemaKey));
		if (d.schemaHash && actual !== d.schemaHash) return null;
		return hash({ ...d, schemaHash: actual });
	}
	return hash(d);
}

/** Cheap read-only check so warm startups skip opening the SQLite writer when all builtins match. */
export function hasBuiltinSeedWork(
	db: Database,
	backends: Set<string>,
): boolean {
	const check = (d: Definition) => {
		const digest = definitionDigest(d);
		if (!digest) return true;
		const rev = `${d.kind}:${d.id}@${d.revision}`;
		const old = db
			.query("SELECT definition_hash FROM capability_revisions WHERE id=?")
			.get(rev) as { definition_hash: string } | null;
		return !old || old.definition_hash !== digest;
	};
	for (const d of selectedBuiltins(backends)) {
		if (check(d)) return true;
	}
	for (const d of toolchainBuiltins) {
		if (
			!db
				.query("SELECT 1 FROM capability_revisions WHERE id=?")
				.get(d.packageRevisionId!)
		)
			continue;
		if (check(d)) return true;
	}
	return false;
}

export function seedBuiltins(
	db: Database,
	backends: Set<string>,
	registerBuiltinInTransaction: (db: Database, d: Definition) => void,
) {
	for (const d of selectedBuiltins(backends))
		registerBuiltinInTransaction(db, d);
	// A toolchain is offered only when its whole package is registered on this host.
	for (const d of toolchainBuiltins) {
		if (
			!db
				.query("SELECT 1 FROM capability_revisions WHERE id=?")
				.get(d.packageRevisionId!)
		)
			continue;
		const name = "capabilities_toolchain";
		db.exec(`SAVEPOINT ${name}`);
		try {
			registerBuiltinInTransaction(db, d);
			db.exec(`RELEASE ${name}`);
		} catch (e) {
			db.exec(`ROLLBACK TO ${name}`);
			db.exec(`RELEASE ${name}`);
			getLogger("capabilities").warn("toolchain.registration_failed", {
				subjectId: `toolchain:${d.id}@${d.revision}`,
				reason: e instanceof Error ? e.message : "unknown",
			});
		}
	}
}
