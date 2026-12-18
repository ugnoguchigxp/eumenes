import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../infrastructure/digest";
import { z } from "zod";
import {
	interestRecords,
	setInitiativeControl,
	readInitiativeControl,
	unavailableControl,
} from "../../domains/dialogue";
import type { AgencyHostDeps } from "./host-types";

export function scopeControl(
	db: Database,
	conversationId: string,
	now: number,
) {
	return readInitiativeControl(db, now, { conversationId });
}
export function controlFor(
	deps: Pick<AgencyHostDeps, "store">,
	conversationId: string,
	now: number,
) {
	try {
		return deps.store.read((db) => scopeControl(db, conversationId, now));
	} catch {
		return unavailableControl;
	}
}

/** Persistent controls are explicitly requested operations of the existing
 * quiet tool. A normal pause remains local and keeps its original semantics. */
export function persistentQuietTool<
	T extends { description: string; parameters: Record<string, unknown> },
>(tool: T): T {
	const props = tool.parameters.properties as Record<
		string,
		{ type: string; enum?: readonly string[] }
	>;
	return {
		...tool,
		description:
			tool.description +
			" 会話を越える継続的な停止・再開を本人が明示したときだけ kind=stop / resume。scope=experience は経験に基づく先回りだけ。target=conversation / profile / interest と本人の依頼箇所の原文 quote を指定。interest は提示済み interestId を付ける。期限は until、無期限なら省略。",
		parameters: {
			...tool.parameters,
			properties: {
				...props,
				kind: {
					type: "string",
					enum: [...props.kind!.enum!, "stop", "resume"],
				},
				scope: { type: "string", enum: ["all", "speech", "experience"] },
				target: {
					type: "string",
					enum: ["conversation", "profile", "interest"],
				},
				quote: { type: "string" },
				interestId: { type: "string" },
				until: { type: "string", description: "時差付き ISO 8601" },
			},
		},
	};
}
const command = z
	.strictObject({
		kind: z.enum(["stop", "resume"]),
		scope: z.enum(["all", "speech", "experience"]),
		target: z.enum(["conversation", "profile", "interest"]),
		quote: z.string().trim().min(1).max(2048),
		interestId: z.string().min(1).max(160).optional(),
		until: z.iso.datetime({ offset: true }).optional(),
	})
	.refine((op) => op.kind === "stop" || op.until === undefined)
	.refine((op) =>
		op.target === "interest"
			? !!op.interestId && op.scope === "experience"
			: !op.interestId,
	);
export async function applyQuietCommand(
	deps: Pick<AgencyHostDeps, "store" | "memory" | "conversation">,
	input: {
		conversationId: string;
		messageId: string | undefined;
		args: string;
		now: () => number;
		signal: AbortSignal;
	},
) {
	const result = (value: unknown, acknowledgement?: string) => ({
		content: JSON.stringify(value),
		acknowledgement,
	});
	let raw;
	try {
		raw = JSON.parse(input.args);
	} catch {
		return null;
	}
	if (
		raw?.kind !== "stop" &&
		raw?.kind !== "resume" &&
		raw?.scope !== "experience" &&
		raw?.target === undefined
	)
		return null;
	const parsed = command.safeParse(raw);
	if (!parsed.success || !input.messageId)
		return result({ status: "refused", reason: "invalid_quiet_operation" });
	const op = parsed.data;
	const { messageId, conversationId } = input;
	return deps.store.write((db) => {
		input.signal.throwIfAborted();
		const at = input.now();
		const source = deps.conversation.sourceInTransaction(db, messageId);
		if (
			source.state !== "available" ||
			source.message.role !== "user" ||
			source.message.conversationId !== conversationId ||
			!source.confirmed ||
			!source.message.text.includes(op.quote) ||
			deps.memory.isBlockedInTransaction?.(db, messageId)
		)
			return result({ status: "refused", reason: "user_request_not_found" });
		const target =
			op.target === "profile"
				? ({ scope: "profile" } as const)
				: op.target === "conversation"
					? ({ scope: "conversation", id: conversationId } as const)
					: ({ scope: "interest", id: op.interestId! } as const);
		if (
			target.scope === "interest" &&
			!interestRecords(db).some(
				(r) =>
					r.interest.id === target.id &&
					r.origins.some((o) => o.conversationIds.includes(conversationId)),
			)
		)
			return result({ status: "refused", reason: "unknown_interest" });
		const context = {
			conversationId,
			...(op.interestId && { interestId: op.interestId }),
		};
		const before = readInitiativeControl(db, at, context);
		if (!before.available) return result({ status: "unavailable" });
		const same = before.rules.find(
			(r) =>
				r.kind === op.scope &&
				r.target.scope === target.scope &&
				("id" in target ? "id" in r.target && target.id === r.target.id : true),
		);
		if (op.kind === "resume" && !same?.stopped)
			return result({
				status: "unchanged",
				active: {
					all: before.all,
					speech: before.speech,
					experience: before.experience,
				},
			});
		// A replay of the same utterance cannot reapply an old stop after a later
		// release. Scope, operation and original revision are part of the identity.
		const h = sha256Hex(
			JSON.stringify([conversationId, messageId, source.revision, op]),
		);
		const operationId = [
			h.slice(0, 8),
			h.slice(8, 12),
			"8" + h.slice(13, 16),
			"8" + h.slice(17, 20),
			h.slice(20, 32),
		].join("-");
		const change = setInitiativeControl(db, at, {
			target,
			operationId,
			kind: op.scope,
			expectedRevision: same?.revision ?? 0,
			action:
				op.kind === "resume"
					? { type: "release" }
					: { type: "stop", untilMs: op.until ? Date.parse(op.until) : null },
		});
		const after = readInitiativeControl(db, at, context);
		const subject = {
			all: "背景の新しい行動と自発的な発話",
			experience: "経験に基づく先回り",
			speech: "自発的な発話",
		}[op.scope];
		const where = {
			profile: "全会話",
			conversation: "この会話",
			interest: "指定した関心",
		}[op.target];
		const when = op.until ? op.until + " まで、" : "";
		const acknowledgement =
			change.status === "saved"
				? where +
					"で" +
					when +
					subject +
					(op.kind === "stop" ? "を停止しました。" : "の停止を解除しました。")
				: undefined;
		return result(
			{
				...change,
				active: {
					all: after.all,
					speech: after.speech,
					experience: after.experience,
				},
			},
			acknowledgement,
		);
	});
}
