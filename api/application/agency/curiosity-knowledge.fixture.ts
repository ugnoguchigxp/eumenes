import type { DiscoveryPlan } from "eumenes-agency/agenda";
import type { Target } from "eumenes-curiosity/graph";
import {
	targetData,
	type MaterialObservation,
	type SourceMethod,
} from "./curiosity-material";

export const flags = {
	experience: true,
	share: true,
	external: false,
	version: "1",
};
export const observation = (
	ref: string,
	root = ref,
	at = 1,
): MaterialObservation => ({
	ref,
	version: "v1",
	kind: "measurement",
	text: "observed",
	origin: "record",
	at,
	causes: [root],
	dependencies: ["message-" + ref],
	conversationIds: ["conversation-" + ref],
});
export const target: Target = {
	subject: "sample",
	predicate: "record agrees",
	kind: "boolean",
	condition: "same units",
	period: "p1",
};
export const localMethod = (
	read: () => boolean,
	source = "primary",
	to = target,
): SourceMethod => ({
	ref: "read-" + source,
	source: { id: source, version: "v1" },
	origins: ["root-" + source],
	description: "original",
	type: "local",
	cost: 0,
	durationMs: 5000,
	target: to,
	read: () => ({ kind: "boolean", value: read() }),
});
export function discovery(ref: string, t: Target = target): DiscoveryPlan {
	return {
		reason: "new evidence",
		evidenceRefs: [ref],
		question: {
			target: targetData(t),
			gap: "observation",
			sameAs: null,
			related: null,
			needed: "same range",
			methodRefs: [],
			alternatives: [],
		},
		interest: {
			existing: null,
			origin: "own",
			topic: "comparison",
			status: "emerging",
			counterexample: false,
		},
		share: null,
	};
}
