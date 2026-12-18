import type { Database } from "bun:sqlite";
import { z } from "zod";
import {
	artifactDefinitionV1,
	bundleSchemaV1,
	bindingV1,
	validators,
	type ArtifactDefinitionV1,
	type BindingV1,
	type FixedDocument,
} from "../contracts";
import { getDocument, type StoredDocument } from "../repository";
import { compileJsonSchemaSubset } from "./json-schema-subset";

function typed<T>(
	stored: StoredDocument | null,
	kind: StoredDocument["kind"],
	schema: z.ZodType<T>,
): FixedDocument<T> | null {
	if (stored?.kind !== kind) return null;
	const parsed = schema.safeParse(stored.document);
	return parsed.success
		? {
				revisionId: stored.revisionId,
				digest: stored.digest,
				document: parsed.data,
			}
		: null;
}
/** A stored command or session binding (HTTP bindings are neither). */
export function bindingInTransaction(
	db: Database,
	revisionId: string,
): FixedDocument<BindingV1> | null {
	return typed(getDocument(db, revisionId), "binding", bindingV1);
}
export function artifactInTransaction(
	db: Database,
	revisionId: string,
): FixedDocument<ArtifactDefinitionV1> | null {
	// Archived launcher revisions cannot be published or used by a stale workspace.
	if (
		revisionId.startsWith("artifact:kanban.board@") ||
		revisionId.startsWith("artifact:codex-tasks.settings@")
	)
		return null;
	return typed(getDocument(db, revisionId), "artifact", artifactDefinitionV1);
}
/**
 * The validator a schema reference names: `builtin:<SchemaKey>` is a validator of this
 * repository, `schema:<id>@<n>` a stored bundle schema compiled from the finite subset.
 * `domain:` references belong to the host, which returns null here, and so does anything unknown.
 */
export function schemaInTransaction(
	db: Database,
	ref: string,
): z.ZodType | null {
	if (ref.startsWith("builtin:")) {
		const key = ref.slice("builtin:".length);
		return Object.hasOwn(validators, key)
			? (validators[key as keyof typeof validators] as z.ZodType)
			: null;
	}
	if (!ref.startsWith("schema:")) return null;
	const document = getDocument(db, ref);
	const stored = typed(document, "schema", bundleSchemaV1);
	if (!stored) return null;
	try {
		return compileJsonSchemaSubset(stored.document.schema);
	} catch {
		return null;
	}
}
