import type { Database } from "bun:sqlite";
import type { Purpose } from "../../settings";
import type { SpeechPreparation } from "../../delivery/contracts";
import type {
	AsrStream,
	BackgroundControl,
	CallSession,
	ControlContract,
	InferencePort,
	Messages,
	Receipt,
	SpeechOverride,
	SpeechPcm,
} from "../contracts";
import type { Env } from "./execute-types";
import type { createRequestValidity } from "./request-validity";
import { createRequestStatus } from "./request-status";
import { createVoiceBinding } from "./voice-binding";
import { bindControlPolicy } from "./control-policy";
import { captureBackgroundControl } from "./background-control";
import { executeRequest as runRequest } from "./execute";
import { validateReceipt as checkReceipt } from "./receipt-authority";
import { createIndependentControls } from "./independent-control";
import { createAnswerAdoptionOperations } from "./answer-adoption";

/** Each clause gets its own short deadline; the turn's authority is still enforced through `parents`. */
const SPEECH_CHUNK_DEADLINE_MS = 60_000;
/** The most output a control request may ask for (a long draft); the provider's own limit still applies. */
const MAX_CONTROL_OUTPUT_TOKENS = 32_768;
/** The longest one attempt may be given (a toolchain's own limit; its contract allows no more). */
const MAX_ATTEMPT_MS = 3_600_000;
type RequestArgs =
	Parameters<typeof runRequest> extends [unknown, ...infer R] ? R : never;
type ControlArgs = [
	string,
	Messages,
	AbortSignal,
	ControlContract?,
	CallSession?,
];
const runControl = (env: Env, ...[id, m, s, c, session]: ControlArgs) =>
	runRequest(
		env,
		id,
		m,
		s,
		undefined,
		undefined,
		undefined,
		c,
		undefined,
		session,
	);

export function createRequestOperations(
	env: Env,
	{
		valid,
		usable,
	}: Pick<ReturnType<typeof createRequestValidity>, "valid" | "usable">,
) {
	const { store, ledger, settings, options, allowed, active } = env;
	function capture(
		db: Database,
		subject: string,
		purpose: Purpose,
		deadline: number,
		snapshot = settings.inTransaction(db),
	) {
		return ledger.captureRequest(db, { subject, purpose, deadline, snapshot });
	}
	function captureDirect(
		subject: string,
		purpose: Purpose,
		deadline: number,
		snapshot = settings.get(),
	) {
		return ledger.captureRequest(null, {
			subject,
			purpose,
			deadline,
			snapshot,
		});
	}
	const executeRequest = (...args: RequestArgs) => runRequest(env, ...args);
	function validateReceipt(db: Database, receipt: Receipt) {
		const captured = ledger.getRequest(db, receipt.requestId);
		if (captured?.controlPolicyRequestId) {
			const policy = ledger.getRequest(db, captured.controlPolicyRequestId);
			if (!policy || !allowed(db, policy)) return false;
		}
		return checkReceipt(db, ledger, receipt, allowed);
	}
	function accept(db: Database, receipt: Receipt) {
		if (
			ledger.getRequest(db, receipt.requestId)?.answerAuthority ||
			!validateReceipt(db, receipt)
		)
			return false;
		ledger.acceptAttempt(db, receipt.requestId, receipt.attemptId);
		return true;
	}
	function acceptDirect(receipt: Receipt) {
		if (!store.read((db) => validateReceipt(db, receipt))) return false;
		ledger.acceptAttempt(null, receipt.requestId, receipt.attemptId);
		return true;
	}
	const answerAdoption = createAnswerAdoptionOperations(env, validateReceipt);
	async function standaloneReceipt(
		purpose: Purpose,
		input: Messages | string | Uint8Array,
		signal: AbortSignal,
		onDelta?: (text: string) => void,
		override?: SpeechOverride,
		preparation?: SpeechPreparation,
		pcm?: SpeechPcm,
	) {
		const id = captureDirect(
			crypto.randomUUID(),
			purpose,
			Date.now() + (purpose === "llm" ? 180_000 : 45_000),
			settings.get(),
		);
		const receipt = await executeRequest(
			id,
			input,
			signal,
			onDelta,
			preparation,
			undefined,
			undefined,
			override,
			undefined,
			undefined,
			pcm,
		);
		if (!acceptDirect(receipt)) throw new Error("permission_revoked");
		return receipt;
	}
	async function standalone(
		purpose: Purpose,
		input: Messages | string | Uint8Array,
		signal: AbortSignal,
		onDelta?: (text: string) => void,
		override?: SpeechOverride,
	) {
		return (await standaloneReceipt(purpose, input, signal, onDelta, override))
			.value;
	}
	const operations = {
		countControlTokens(messages: Messages) {
			const count = options.countControlTokens?.(messages) ?? null;
			return count !== null && Number.isSafeInteger(count) && count >= 0
				? count
				: null;
		},
		captureBackgroundControlInTransaction(
			db: Database,
			input: BackgroundControl,
		) {
			return captureBackgroundControl(db, input, {
				ledger,
				snapshot: () => structuredClone(settings.inTransaction(db)),
				capture,
			});
		},
		captureControlInTransaction(
			db: Database,
			input: {
				subject: string;
				policySubject: string;
				deadline: number;
				maxOutputTokens: number;
				attemptMs?: number;
			},
		) {
			const root = ledger.findRequest(db, input.policySubject, "llm");
			if (!root || !allowed(db, root)) throw new Error("permission_revoked");
			const snapshot = structuredClone(root.snapshot);
			const requestId = capture(
				db,
				input.subject,
				"llm",
				Math.min(input.deadline, root.deadline),
				snapshot,
			);
			bindControlPolicy(db, ledger, requestId, root.id);
			ledger.updateRequest(
				db,
				requestId,
				{
					mode: "control",
					outputLimit: Math.min(
						MAX_CONTROL_OUTPUT_TOKENS,
						Math.max(1, input.maxOutputTokens),
					),
					attemptMs:
						input.attemptMs === undefined
							? null
							: Math.min(MAX_ATTEMPT_MS, Math.max(1000, input.attemptMs)),
					contextPolicy: "exact",
					parents: [...root.parents],
				},
				(r) => r.status === "pending",
			);
			return requestId;
		},
		extendDeadlineInTransaction(
			db: Database,
			subject: string,
			deadline: number,
		) {
			// Every row of the subject: a control request is bounded by its root's deadline even after the root's answer.
			ledger.extendSubjectDeadline(db, subject, deadline);
		},
		...createIndependentControls(ledger, settings.inTransaction, capture),
		executeControl(...[id, messages, signal, control, session]: ControlArgs) {
			if (ledger.getRequestCommitted(id)?.mode !== "control")
				throw new Error("invalid_control_request");
			return runControl(env, id, messages, signal, control, session);
		},
		setContextPolicyInTransaction(
			db: Database,
			requestId: string,
			_policy: "exact",
		) {
			if (
				!ledger.updateRequest(
					db,
					requestId,
					{ contextPolicy: "exact" },
					(r) => r.status === "pending",
				)
			)
				throw new Error("permission_revoked");
		},
		flushCancelledRequests(requestIds: string[]) {
			for (const requestId of requestIds)
				if (ledger.getRequestCommitted(requestId)?.status === "cancelled")
					active.get(requestId)?.controller.abort();
		},
		snapshotFor(db: Database, subject: string) {
			return ledger.findAnyBySubject(db, subject)?.snapshot ?? null;
		},
		bindInTransaction: createVoiceBinding(ledger, valid, allowed),
		async cancelSubject(subject: string) {
			ledger.cancelSubject(null, subject);
			for (const a of active.values())
				if (
					a.row.subject === subject ||
					a.row.subject.startsWith(`${subject}:speech:`)
				)
					a.controller.abort();
		},
		captureInTransaction: capture,
		executeAsrStream: (id: string, input: AsrStream, signal: AbortSignal) =>
			executeRequest(id, input, signal),
		executeRequest: (
			id: string,
			input: Messages | string | Uint8Array,
			signal: AbortSignal,
			preparation?: SpeechPreparation,
			session?: CallSession,
			pcm?: SpeechPcm,
		) =>
			executeRequest(
				id,
				input,
				signal,
				undefined,
				preparation,
				undefined,
				undefined,
				undefined,
				session,
				undefined,
				pcm,
			),
		executeStream: (
			...[
				id,
				messages,
				signal,
				onDelta,
				preparation,
				tools,
				session,
				outputContract,
			]: Parameters<NonNullable<InferencePort["executeStream"]>>
		) =>
			executeRequest(
				id,
				messages,
				signal,
				onDelta,
				preparation,
				tools,
				undefined,
				undefined,
				session,
				outputContract,
			),
		liveRequest: (id: string) => store.read((db) => usable(db, id)),
		captureSpeechChunkInTransaction(
			db: Database,
			voiceSubject: string,
			index: number,
		) {
			const original = ledger.findRequest(db, voiceSubject, "tts");
			if (!original || !original.parents.every((id) => usable(db, id)))
				throw new Error("permission_revoked");
			const id = capture(
				db,
				`${voiceSubject}:speech:${index}`,
				"tts",
				Math.max(original.deadline, Date.now() + SPEECH_CHUNK_DEADLINE_MS),
				original.snapshot,
			);
			ledger.updateRequest(db, id, { parents: [...original.parents] });
			return id;
		},
		acceptInTransaction: accept,
		...answerAdoption.operations,
		...createRequestStatus(ledger, allowed),
		validateReceiptInTransaction: validateReceipt,
		requestFor(db: Database, subject: string, purpose: Purpose) {
			return ledger.findRequest(db, subject, purpose)?.id ?? null;
		},
		validInTransaction: valid,
		validRequest(id: string) {
			return store.read((db) => valid(db, id));
		},
		answer: (messages: Messages, signal: AbortSignal) =>
			standalone("llm", messages, signal) as Promise<string>,
		answerStream: (
			messages: Messages,
			signal: AbortSignal,
			onDelta: (text: string) => void,
		) => standalone("llm", messages, signal, onDelta) as Promise<string>,
		transcribe: (wav: Uint8Array, signal: AbortSignal) =>
			standalone("asr", wav, signal) as Promise<string>,
	};
	return {
		flushAnswerEnds: answerAdoption.flushAnswerEnds,
		capture,
		captureDirect,
		executeRequest,
		accept,
		acceptDirect,
		standaloneReceipt,
		operations,
	};
}
