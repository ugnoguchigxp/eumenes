export type PersonModelItem = {
	modelId: string;
	name: string;
	revision: number;
	generation: number;
	capturing: boolean;
};
export type PersonModelNode = {
	id: string;
	focus: string;
	evidenceIds: string[];
} & (
	| {
			kind: "condition";
			condition: string;
			yes: string | null;
			no: string | null;
			unknown: string | null;
			ask: string | null;
	  }
	| { kind: "answer"; response: string; reason: string | null }
);
export type PersonModelTree = {
	id: string;
	topic: string;
	scene: string;
	root: string;
	nodes: PersonModelNode[];
};
export type PersonModelEvidence = { id: string; kind: string; quote: string };
export type PersonModelVersion = {
	version: number;
	createdAt: string;
	allowed: boolean;
	usable: boolean;
	shared: boolean;
};
export type PersonModelView = PersonModelItem & {
	topics: string[];
	topicProgress: Array<{
		topic: string;
		status: "deferred" | "confirmed" | "pending" | "unobserved";
		open: number;
	}>;
	trees: PersonModelTree[];
	evidence: PersonModelEvidence[];
	conflicts: Array<{ treeId: string; nodeId: string; evidenceIds: string[] }>;
	questions: Array<{
		id: string;
		topic: string;
		question: string;
		status: "ready" | "waiting" | "resolved" | "deferred";
	}>;
	versions: PersonModelVersion[];
	replays: Array<{ id: string; version: number }>;
	captures: Array<{
		runId: string;
		status: "queued" | "applied" | "stale" | "failed";
	}>;
};
export type PersonModelReplay = {
	replayId: string;
	version: number;
	revision: number;
	evidence: PersonModelEvidence[];
	turns: Array<{
		id: string;
		state: "queued" | "completed" | "failed" | "cancelled";
		available: boolean;
		text?: string;
		answer: {
			text: string;
			focus: string | null;
			reason: string | null;
			evidenceIds: string[];
			steps: Array<{ id: string; text: string }>;
		} | null;
	}>;
};
export type PersonModelWorkspaceData = {
	items: PersonModelItem[];
	model: PersonModelView | null;
	replay: PersonModelReplay | null;
	evaluation: PersonModelEvaluation | null;
};
export type PersonModelEvaluation = {
	revision: number;
	state:
		"collect" | "baseline" | "review" | "run" | "score" | "audit" | "complete";
	method: "fixed" | "adaptive";
	rubric: string | null;
	rounds: number;
	next: { id: string; scene: string } | null;
	pairs: string[];
	trials: Array<{
		trialId: string;
		caseId: string;
		scene: string;
		styleRequired?: boolean;
		answers: string[];
		clues: Array<{ id: string; whenAsked: string }>;
		baseline?: { focus: string; response: string; action: string };
		method?: "tree" | "excerpts";
		evidence?: PersonModelEvidence[];
	}>;
	failed: boolean;
	incompleteReplay?: { ready: number; failed: number } | null;
	canScore: boolean;
	result: unknown;
};
export type PersonModelAction =
	| "create"
	| "select"
	| "capture"
	| "discard"
	| "correct"
	| "reopen-topic"
	| "save"
	| "permit"
	| "share"
	| "unshare"
	| "delete"
	| "replay"
	| "show-replay"
	| "send"
	| "cancel"
	| "eval-plan"
	| "eval-freeze"
	| "eval-baseline"
	| "eval-launch"
	| "eval-clue"
	| "eval-blind"
	| "eval-rate"
	| "eval-audit";
export type DispatchPersonModel = (
	action: PersonModelAction,
	values: Record<string, string | boolean>,
) => Promise<boolean>;
