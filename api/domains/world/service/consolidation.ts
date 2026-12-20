import type { Database } from "bun:sqlite";
import type { AccessContext, SourceRef } from "eumenes-memory";
import type { Assertion, ScopeRef } from "eumenes-world-model";
import { canonicalJson, sha256Hex } from "../../../infrastructure/digest";
import type { SourceAdapter } from "../contracts";
import {
	consolidationIdentity,
	consolidationMode,
	type ConsolidationContext,
	type ConsolidationIdentity,
	type ConsolidationSourceStamp,
	type SemanticReview,
} from "../contracts/consolidation";
import {
	bindIdentity,
	claimVersionKey,
	consolidationPairKey,
	consolidationPairs,
	consolidationSourceStopped,
	hasSeparation,
	incidentConsolidationPairs,
	consolidationPolicy,
	identityOf,
	keepSeparate as saveSeparation,
	purgeConsolidationSource,
	sameFactVersions,
	saveConsolidationPair,
	separatePairs,
	setConsolidationMode,
	stopConsolidatedVersion,
	stopConsolidatedFact,
	stoppedFacts,
	stoppedVersions,
	type ConsolidationPair,
} from "../repository/consolidation";
import { isExcluded } from "../repository/working-set";
import { assertionSourceRefs, sourceKeyOf } from "./inputs";
import { consolidationGroups } from "./consolidation-projection";
import type { createConsolidationGuards } from "./consolidation-guards";
import { SourceAccessError } from "./source-adapter";

const MAX_ROOTS = 4;
const MAX_QUOTE = 600;
const POLICY_VERSION = 1;
const hash = (value: unknown) =>
	sha256Hex(
		canonicalJson(value, { keyOrder: "codeUnit", omitUndefined: true }),
	);
const eq = (a: unknown, b: unknown) => hash(a) === hash(b);
const claimRef = ({ id, revision }: Assertion) => ({ id, revision });
const dimensions = (a: Assertion) => [
	a.subjectId,
	a.payload,
	a.condition,
	a.validTime ?? null,
];
const identityKey = ({
	origin,
	caseId,
	episodeId,
	propositionId,
}: ConsolidationIdentity) => [origin, caseId, episodeId, propositionId];
const factOf = (identity: ConsolidationIdentity, assertion: Assertion) =>
	hash([identityKey(identity), dimensions(assertion)]);

type Access = {
	db: Database;
	scope: ScopeRef;
	access: AccessContext;
	restoreEpoch: string;
};
type Ports = {
	adapters: ReadonlyMap<string, SourceAdapter>;
	blocked?: (db: Database, ids: readonly string[]) => ReadonlySet<string>;
	guards?: ReturnType<typeof createConsolidationGuards>;
};
type Prepared = {
	pair: ConsolidationPair;
	membershipKey: string;
	contexts: [ConsolidationContext[], ConsolidationContext[]];
	quotes: [string[], string[]];
};

function createConsolidationRead(
	stampIsCurrent: (context: Access, stamp: ConsolidationSourceStamp) => boolean,
	isBlocked: (context: Access, refs: readonly SourceRef[]) => boolean,
	guards: Ports["guards"],
	contextWindow: ReturnType<typeof sourceReaders>["contextWindow"],
) {
	function currentPairs(context: Access, assertions: readonly Assertion[]) {
		const { db, scope, restoreEpoch } = context;
		const policy = consolidationPolicy(db, scope);
		const revisionOf = new Map(assertions.map((a) => [a.id, a.revision]));
		return consolidationPairs(db, scope, [...revisionOf.keys()]).filter(
			(pair) =>
				pair.left.revision === revisionOf.get(pair.left.id) &&
				pair.right.revision === revisionOf.get(pair.right.id) &&
				pair.restoreEpoch === restoreEpoch &&
				pair.modeGeneration === policy.generation &&
				!isBlocked(
					context,
					pair.inputs.map((entry) => entry.ref),
				) &&
				pair.inputs.every((input) => stampIsCurrent(context, input)) &&
				pair.windows.every(({ anchor, stamps }) =>
					eq(
						contextWindow(context, anchor)?.map(({ stamp }) => stamp) ?? null,
						stamps,
					),
				) &&
				[pair.left, pair.right].every((ref, i) =>
					eq(identityOf(db, scope, ref), pair.identities[i]),
				),
		);
	}

	function project(
		context: Access,
		assertions: readonly Assertion[],
		raw: boolean,
	) {
		const { db, scope } = context;
		const stopped = stoppedVersions(db, scope);
		const policy = consolidationPolicy(db, scope);
		const facts = stoppedFacts(db, scope);
		const live = assertions.filter((a) => {
			const key = claimVersionKey(a);
			if (stopped.has(key) || guards?.has(scope, "stop", key)) return false;
			if (!facts.size && !guards?.hasRecords()) return true;
			const record = identityOf(db, scope, a);
			return (
				!record ||
				(!facts.has(record.factKey) &&
					!guards?.has(scope, "fact", record.factKey))
			);
		});
		if (raw || policy.mode === "off" || policy.mode === "preview") return live;
		const groups = activeGroups(context, live, currentPairs(context, live));
		const hidden = new Set(
			groups.flatMap((group) =>
				group.ids.filter((id) => id !== group.representative),
			),
		);
		return live.filter((a) => !hidden.has(a.id));
	}

	function activeGroups(
		context: Access,
		assertions: readonly Assertion[],
		pairs: readonly ConsolidationPair[],
	) {
		const { db, scope } = context;
		const constraints = separatePairs(db, scope);
		for (const pair of pairs) {
			const key = consolidationPairKey(pair.left.id, pair.right.id);
			if (guards?.has(scope, "separate", key)) constraints.add(key);
		}
		return consolidationGroups(assertions, pairs, constraints);
	}

	return { currentPairs, project, activeGroups };
}

function sourceReaders({ adapters, blocked, guards }: Ports) {
	const current = ({ db, access }: Access, ref: SourceRef) => {
		try {
			return (
				adapters.get(ref.namespace)?.consolidationStamp?.(db, access, ref) ??
				null
			);
		} catch (error) {
			if (!(error instanceof SourceAccessError)) throw error;
			return null;
		}
	};
	const isBlocked = (context: Access, refs: readonly SourceRef[]) =>
		(blocked?.(
			context.db,
			refs.map((ref) => ref.id),
		).size ?? 0) > 0 ||
		refs.some((ref) => {
			const key = sourceKeyOf(ref);
			return (
				guards?.has(context.scope, "source", key) ||
				consolidationSourceStopped(context.db, context.scope, key)
			);
		});
	const stampIsCurrent = (context: Access, input: ConsolidationSourceStamp) =>
		current(context, input.ref)?.generation === input.generation;
	const contextWindow = (context: Access, ref: SourceRef) =>
		adapters
			.get(ref.namespace)
			?.consolidationContext?.(context.db, context.access, ref) ?? null;
	return { current, isBlocked, stampIsCurrent, contextWindow };
}

function allowed({ db, scope }: Access, assertion: Assertion) {
	return (
		assertion.lifecycle === "active" &&
		assertion.origin === "user_report" &&
		!isExcluded(db, scope, "claim", assertion.id, assertion.revision)
	);
}

export function createWorldConsolidation(ports: Ports) {
	const { adapters, guards } = ports;
	const { current, isBlocked, stampIsCurrent, contextWindow } =
		sourceReaders(ports);
	const bound = (context: Access, assertion: Assertion) => {
		const record = identityOf(context.db, context.scope, assertion);
		return record &&
			stampIsCurrent(context, record.anchor) &&
			!isBlocked(context, [record.anchor.ref])
			? record
			: null;
	};
	const isSeparate = (
		db: Database,
		scope: ScopeRef,
		left: string,
		right: string,
	) => {
		const key = consolidationPairKey(left, right);
		return (
			hasSeparation(db, scope, left, right) ||
			guards?.has(scope, "separate", key) === true
		);
	};

	/** Host-confirmed episode anchor; association is tied to that exact claim revision. */
	function bind(
		context: Access,
		assertion: Assertion,
		input: unknown,
		anchor: SourceRef,
	) {
		const identity = consolidationIdentity.parse(input);
		const stamp = current(context, anchor);
		if (
			(!allowed(context, assertion) &&
				!(
					assertion.lifecycle === "candidate" &&
					assertion.origin === "user_report"
				)) ||
			!stamp ||
			isBlocked(context, [anchor])
		)
			return false;
		const { db, scope } = context;
		const previous = identityOf(db, scope, assertion);
		if (
			previous &&
			eq(identityKey(previous), identityKey(identity)) &&
			eq(previous.anchor, stamp)
		)
			return true;
		const record = {
			...identity,
			factKey: factOf(identity, assertion),
			anchorKey: sourceKeyOf(anchor),
			anchor: stamp,
			generation: (previous?.generation ?? 0) + 1,
		};
		bindIdentity(db, scope, assertion, record);
		return true;
	}

	function pairDependencies(
		context: Access,
		a: Assertion,
		withContext: boolean,
	) {
		const evidence = a.evidence;
		if (
			!evidence.length ||
			evidence.length > MAX_ROOTS ||
			evidence.some(
				(e) => e.kind !== "user_statement" || e.stance !== "supports",
			)
		)
			return null;
		const quotes: string[] = [];
		const contexts: ConsolidationContext[] = [];
		const windows: ConsolidationPair["windows"] = [];
		const inputs: ConsolidationSourceStamp[] = [];
		const refs = assertionSourceRefs([a]);
		for (const ref of refs) {
			const stamp = current(context, ref);
			if (!stamp) return null;
			inputs.push(stamp);
		}
		for (const { source } of evidence) {
			const adapter = adapters.get(source.namespace);
			const content = adapter?.readAuthorizedContent(
				context.db,
				context.access,
				source,
			);
			if (
				content?.status !== "ok" ||
				!content.text.trim() ||
				content.text.length > MAX_QUOTE
			)
				return null;
			quotes.push(content.text);
			if (!withContext) continue;
			const nearby = contextWindow(context, source);
			if (!nearby) return null;
			const stamps = nearby.map((item) => item.stamp);
			windows.push({ anchor: source, stamps });
			contexts.push(...nearby);
			inputs.push(...stamps);
		}
		return { quotes, contexts, inputs, windows };
	}

	function prepare(
		context: Access,
		left: Assertion,
		right: Assertion,
		route: string,
	): Prepared | null {
		const { db, scope, restoreEpoch } = context;
		const policy = consolidationPolicy(db, scope);
		if (
			policy.mode === "off" ||
			!allowed(context, left) ||
			!allowed(context, right) ||
			left.id === right.id ||
			!eq(dimensions(left), dimensions(right)) ||
			!eq(left.freshnessPolicy, right.freshnessPolicy) ||
			left.observedAt !== right.observedAt ||
			isSeparate(db, scope, left.id, right.id)
		)
			return null;
		const a = bound(context, left);
		const b = bound(context, right);
		if (!a || !b || a.factKey !== b.factKey) return null;
		const exact =
			left.predicate === right.predicate &&
			eq(
				left.evidence.map((e) => e.source),
				right.evidence.map((e) => e.source),
			) &&
			eq(left.inputManifest, right.inputManifest);
		if (!exact && (policy.mode === "exact" || !route)) return null;
		const l = pairDependencies(context, left, !exact);
		const r = pairDependencies(context, right, !exact);
		if (!l || !r) return null;
		const stamps = [...l.inputs, ...r.inputs, a.anchor, b.anchor];
		const inputs = [
			...new Map(stamps.map((item) => [hash(item), item])).values(),
		];
		if (
			isBlocked(
				context,
				inputs.map((input) => input.ref),
			)
		)
			return null;
		const id = sha256Hex(consolidationPairKey(left.id, right.id));
		const membership = incidentConsolidationPairs(
			db,
			scope,
			left.id,
			right.id,
		).filter((pair) => pair.id !== id);
		const identities: Prepared["pair"]["identities"] = [a, b];
		const windows = [...l.windows, ...r.windows];
		const preparedKey = hash([
			POLICY_VERSION,
			exact ? "" : route,
			policy.generation,
			restoreEpoch,
			claimRef(left),
			claimRef(right),
			inputs,
			windows,
			identities,
		]);
		return {
			pair: {
				id,
				left: claimRef(left),
				right: claimRef(right),
				representative: [left.id, right.id].sort()[0]!,
				kind: exact ? "exact" : "semantic",
				preparedKey,
				restoreEpoch,
				modeGeneration: policy.generation,
				inputs,
				windows,
				identities,
			},
			membershipKey: hash(membership),
			contexts: [l.contexts, r.contexts],
			quotes: [l.quotes, r.quotes],
		};
	}

	function adopt(
		context: Access,
		prepared: Prepared,
		left: Assertion,
		right: Assertion,
		route: string,
		choice?: SemanticReview,
	) {
		const next = prepare(context, left, right, route);
		if (
			!next ||
			next.pair.preparedKey !== prepared.pair.preparedKey ||
			next.membershipKey !== prepared.membershipKey
		)
			return false;
		const pair = next.pair;
		if (pair.kind === "semantic") {
			if (
				!choice ||
				!next.quotes[0].some((quote) => quote.includes(choice.leftQuote)) ||
				!next.quotes[1].some((quote) => quote.includes(choice.rightQuote))
			)
				return false;
			pair.representative = pair[choice.representative].id;
		}
		saveConsolidationPair(
			context.db,
			context.scope,
			pair,
			pair.inputs.map(({ ref }) => sourceKeyOf(ref)),
		);
		return true;
	}

	/** Identity is proposition-specific, so a fact correction does not silence other facts of the same event. */
	function equivalentVersions(
		db: Database,
		scope: ScopeRef,
		old: { id: string; revision: number },
	) {
		const identity = identityOf(db, scope, old);
		return identity ? sameFactVersions(db, scope, identity.factKey) : [old];
	}

	return {
		bind,
		prepare,
		adopt,
		...createConsolidationRead(
			stampIsCurrent,
			isBlocked,
			guards,
			contextWindow,
		),
		equivalentVersions,
		mode: consolidationPolicy,
		setMode: (db: Database, scope: ScopeRef, mode: unknown) =>
			setConsolidationMode(db, scope, consolidationMode.parse(mode)),
		pairs: consolidationPairs,
		keepSeparate(db: Database, scope: ScopeRef, left: string, right: string) {
			guards?.record(scope, [
				{ kind: "separate", ref: consolidationPairKey(left, right) },
			]);
			saveSeparation(db, scope, left, right);
		},
		isSeparate,
		forgetSources(db: Database, scope: ScopeRef, keys: readonly string[]) {
			for (const key of keys) purgeConsolidationSource(db, scope, key);
			guards?.record(
				scope,
				keys.map((ref) => ({ kind: "source", ref })),
			);
		},
		promoteIdentity(
			db: Database,
			scope: ScopeRef,
			id: string,
			before: number,
			after: number,
		) {
			const identity = identityOf(db, scope, { id, revision: before });
			if (identity) bindIdentity(db, scope, { id, revision: after }, identity);
		},
		stopFact(
			db: Database,
			scope: ScopeRef,
			old: { id: string; revision: number },
			replacement?: Assertion,
		) {
			const identity = identityOf(db, scope, old);
			if (
				!identity ||
				(replacement && factOf(identity, replacement) === identity.factKey)
			)
				return;
			const equivalents = equivalentVersions(db, scope, old);
			stopFactVersions(db, scope, identity.factKey, equivalents, guards);
		},
	};
}

function stopFactVersions(
	db: Database,
	scope: ScopeRef,
	factKey: string,
	equivalents: { id: string; revision: number }[],
	guards: Ports["guards"],
) {
	guards?.record(scope, [
		{ kind: "fact", ref: factKey },
		...equivalents.map((ref) => ({
			kind: "stop" as const,
			ref: claimVersionKey(ref),
		})),
	]);
	for (const ref of equivalents) stopConsolidatedVersion(db, scope, ref);
	stopConsolidatedFact(db, scope, factKey);
}
