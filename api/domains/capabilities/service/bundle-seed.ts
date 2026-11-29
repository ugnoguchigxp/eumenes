import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import {
	capabilityBundleV1,
	hash,
	validators,
	type ArtifactDefinitionV1,
	type BundleHost,
	type BundleIssue,
	type CapabilityBundleV1,
	type FixedDocument,
} from "../contracts";
import { publishedArtifacts } from "./artifacts";
import { bundleFiles } from "./bundle-files";
import { zSchema } from "./schema";

type DocumentKind = "schema" | "binding" | "artifact";

export type BundleSeedSkip = {
	name: string;
	reason: string;
	count?: number;
	issue?: BundleIssue;
};

export function parseBundle(
	raw: unknown,
):
	| { parsed: false; issues: BundleIssue[] }
	| { parsed: true; data: CapabilityBundleV1 } {
	const parsed = capabilityBundleV1.safeParse(raw);
	if (!parsed.success)
		return {
			parsed: false,
			issues: parsed.error.issues.map((i) => ({
				code: "invalid_format" as const,
				path: i.path.join("/"),
			})),
		};
	return { parsed: true, data: parsed.data };
}

/**
 * Fast read-only check: true when every schema, binding, artifact and definition in a parsed bundle
 * is already stored with the exact same digest/hash, so seeding would register nothing.
 */
export function isBundleAlreadySeeded(
	db: Database,
	bundle: CapabilityBundleV1,
): boolean {
	const checkDoc = (
		kind: DocumentKind,
		doc: { id: string; revision: number },
	) => {
		const row = db
			.query("SELECT digest FROM capability_documents WHERE id=? AND kind=?")
			.get(`${kind}:${doc.id}@${doc.revision}`, kind) as {
			digest: string;
		} | null;
		return !!row && row.digest === hash(doc);
	};
	for (const s of bundle.schemas) if (!checkDoc("schema", s)) return false;
	for (const b of bundle.bindings) if (!checkDoc("binding", b)) return false;
	for (const a of bundle.artifacts) if (!checkDoc("artifact", a)) return false;
	for (const item of bundle.definitions) {
		const d = item as {
			kind?: unknown;
			id?: unknown;
			revision?: unknown;
			schemaKey?: unknown;
			schemaHash?: unknown;
		};
		if (
			typeof d.kind !== "string" ||
			typeof d.id !== "string" ||
			typeof d.revision !== "number"
		)
			return false;
		let digest: string;
		if (typeof d.schemaKey === "string") {
			if (!Object.hasOwn(validators, d.schemaKey)) return false;
			const actual = hash(zSchema(d.schemaKey as keyof typeof validators));
			if (typeof d.schemaHash === "string" && d.schemaHash !== actual)
				return false;
			digest = hash({ ...d, schemaHash: actual });
		} else {
			digest = hash(d);
		}
		const row = db
			.query("SELECT definition_hash FROM capability_revisions WHERE id=?")
			.get(`${d.kind}:${d.id}@${d.revision}`) as {
			definition_hash: string;
		} | null;
		if (!row || row.definition_hash !== digest) return false;
	}
	return true;
}

export function logBundleSkipped(
	name: string,
	reason: string,
	count?: number,
	issue?: BundleIssue,
) {
	getLogger("capabilities").warn("capability.bundle_skipped", {
		subjectId: issue?.ref ?? name,
		source: name,
		reason,
		...(count === undefined ? {} : { issueCount: count }),
		...(issue ? { validationPath: issue.path } : {}),
	});
}

export function createBundleSeeder(deps: {
	checkParsed: (
		db: Database,
		bundle: CapabilityBundleV1,
		host: BundleHost,
		published?: FixedDocument<ArtifactDefinitionV1>[],
	) => { issues: BundleIssue[] };
	importParsed: (
		db: Database,
		bundle: CapabilityBundleV1,
		host: BundleHost,
		options: {
			throwOnIssues: false;
			published?: FixedDocument<ArtifactDefinitionV1>[];
		},
	) => { issues: BundleIssue[]; registered: string[] };
}) {
	/**
	 * Read-only pre-check for `seed()`: returns whether any shipped bundle could register new entries,
	 * plus the skipped warnings to emit if no write transaction is needed.
	 */
	function planBundleSeedInTransaction(
		db: Database,
		host: BundleHost | undefined,
		files: readonly { name: string; raw: unknown }[],
	): { needsWrite: boolean; skipped: BundleSeedSkip[] } {
		if (!host)
			return {
				needsWrite: false,
				skipped: files.map(({ name }) => ({ name, reason: "no_bundle_host" })),
			};
		const skipped: BundleSeedSkip[] = [];
		let published: FixedDocument<ArtifactDefinitionV1>[] | undefined;
		for (const { name, raw } of files) {
			const parsed = parseBundle(raw);
			if (!parsed.parsed) {
				skipped.push({
					name,
					reason: parsed.issues[0]!.code,
					count: parsed.issues.length,
					issue: parsed.issues[0],
				});
				continue;
			}
			if (isBundleAlreadySeeded(db, parsed.data)) continue;
			published ??= publishedArtifacts(db);
			const checked = deps.checkParsed(db, parsed.data, host, published);
			if (checked.issues.length > 0) {
				skipped.push({
					name,
					reason: checked.issues[0]!.code,
					count: checked.issues.length,
					issue: checked.issues[0],
				});
				continue;
			}
			return { needsWrite: true, skipped: [] };
		}
		return { needsWrite: false, skipped };
	}

	/**
	 * Register the reviewed bundles of the repository. A bundle the host cannot run (a missing
	 * adapter, an unavailable runtime) is skipped whole and logged; it never fails startup.
	 */
	function seedBundlesInTransaction(
		db: Database,
		host: BundleHost | undefined,
		files: readonly { name: string; raw: unknown }[] = bundleFiles(),
	) {
		let published: FixedDocument<ArtifactDefinitionV1>[] | undefined;
		for (const { name, raw } of files) {
			if (!host) {
				logBundleSkipped(name, "no_bundle_host");
				continue;
			}
			const parsed = parseBundle(raw);
			if (!parsed.parsed) {
				logBundleSkipped(
					name,
					parsed.issues[0]!.code,
					parsed.issues.length,
					parsed.issues[0],
				);
				continue;
			}
			if (isBundleAlreadySeeded(db, parsed.data)) continue;
			published ??= publishedArtifacts(db);
			const result = deps.importParsed(db, parsed.data, host, {
				throwOnIssues: false,
				published,
			});
			if (result.issues.length) {
				logBundleSkipped(
					name,
					result.issues[0]!.code,
					result.issues.length,
					result.issues[0],
				);
				continue;
			}
			if (result.registered.length > 0) published = undefined;
		}
	}

	return {
		planBundleSeedInTransaction,
		seedBundlesInTransaction,
		logBundleSkipped,
	};
}
