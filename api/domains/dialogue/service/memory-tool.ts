import { z } from "zod";
import { systemContext } from "../../../infrastructure/system-context";
import { stateKinds } from "../../memory/contracts";
import type { AgentToolDefinition } from "../contracts";
import {
	GOAL_ACTIONS,
	goalFields,
	goalOperation,
} from "../contracts/goal-operation";

const memoryKinds = [
	"forget",
	"remember",
	"repair_goal_memory",
	"correct",
	"goal",
	"withdraw",
	"suppress",
] as const;
const day = z
	.string()
	.trim()
	.regex(/^\d{4}(-\d{2}(-\d{2})?)?$/u);

const record = z.strictObject({
	kind: z.enum(stateKinds).optional(),
	semanticKey: z.string().trim().min(1).max(160).optional(),
	subject: z.enum(["self", "other"]).optional(),
	sensitive: z.boolean().optional(),
	text: z.string().trim().min(1).max(500),
	polarity: z.enum(["affirmed", "negated"]).optional(),
	validFrom: day.optional(),
	validUntil: day.optional(),
});

const requestFields = {
	what: z.string().trim().min(1).max(500),
	detail: z.string().trim().max(1000).optional(),
	ref: z
		.string()
		.trim()
		.regex(/^m\d{1,6}$/u)
		.optional(),
	quote: z.string().trim().min(1).max(500).optional(),
};
const correctionQuote = requestFields.quote;
const savesMemory = (kind: string) =>
	kind === "remember" || kind === "repair_goal_memory";

/** The execution input, also accepted for calls made with the previous tool definition. */
const memoryRequest = z
	.strictObject({
		operation: z.literal("request"),
		kind: z.enum(memoryKinds),
		...requestFields,
		correctionQuote,
		memory: record.optional(),
		goal: goalOperation.optional(),
	})
	.superRefine((args, ctx) => {
		const missing = (path: string[]) =>
			ctx.addIssue({ code: "custom", path, message: "required" });
		if (args.goal) {
			if (args.kind !== "goal")
				ctx.addIssue({ code: "custom", path: ["goal"], message: "unexpected" });
			else if (args.goal.action !== "list" && !args.quote) missing(["quote"]);
		}
		if (args.kind === "repair_goal_memory") {
			if (!args.correctionQuote) missing(["correctionQuote"]);
		} else if (args.correctionQuote) {
			ctx.addIssue({
				code: "custom",
				path: ["correctionQuote"],
				message: "unexpected",
			});
		}
		if (!savesMemory(args.kind) && args.kind !== "correct") return;
		if (!args.quote) missing(["quote"]);
		if (!args.memory) return missing(["memory"]);
		if (savesMemory(args.kind)) {
			if (!args.memory.kind) missing(["memory", "kind"]);
			if (!args.memory.semanticKey) missing(["memory", "semanticKey"]);
		}
	});

/** Registered goal operations have their own host. A slot operation does not need a separate target description. */
const registeredGoalRequest = z.strictObject({
	operation: z.literal("request"),
	kind: z.literal("goal"),
	what: z.string().optional(),
	detail: z.string().optional(),
	quote: requestFields.quote,
	goal: goalOperation,
});

const agentOperation = z.strictObject({
	target: z.literal("agent"),
	action: z.enum(["remember", "correct", "forget"]),
	what: requestFields.what,
	quote: requestFields.quote.unwrap(),
	agentRef: z
		.string()
		.regex(/^(?:s[1-9]\d*|alias)$/u)
		.optional(),
	image: z
		.string()
		.regex(/^p?i[1-9]\d*$/u)
		.optional(),
	person: z.string().trim().min(1).max(60).optional(),
	form: z.string().trim().min(1).max(60).optional(),
	traits: z.string().trim().min(1).max(160).optional(),
	variant: z.string().trim().min(1).max(80).optional(),
	wholeForm: z.boolean().optional(),
	alias: z.string().trim().min(1).max(60).optional(),
	negated: z.boolean().optional(),
});
export const appearanceProposal = agentOperation
	.pick({ quote: true, person: true, form: true, traits: true, variant: true })
	.required({ person: true, form: true, traits: true })
	.extend({ image: z.string().regex(/^i[1-9]\d*$/u) });
export type MemoryRequestArgs = z.infer<typeof memoryRequest> & {
	agent?: z.infer<typeof agentOperation>;
};
export type MemoryArgs =
	| MemoryRequestArgs
	| (z.infer<typeof registeredGoalRequest> & { ref?: never; memory?: never });

const recordFields = {
	recordKind: "kind",
	semanticKey: "semanticKey",
	subject: "subject",
	sensitive: "sensitive",
	text: "text",
	polarity: "polarity",
	validFrom: "validFrom",
	validUntil: "validUntil",
} as const;
const slotFields = {
	slot: "slot",
	desiredState: "desiredState",
	priority: "priority",
	deadline: "deadline",
	design: "design",
	criterionIds: "criterionIds",
	memoryRef: "memoryRef",
} as const;
const permissionFields = {
	permissionQuote: "quote",
	workspaceRef: "workspaceRef",
	workMode: "mode",
	readablePaths: "readablePaths",
	writablePaths: "writablePaths",
	checkRefs: "checkRefs",
} as const;
const permitFields = { permitId: "id", permitRevision: "revision" } as const;
const permissionKeys = Object.keys(permissionFields);
const permitKeys = Object.keys(permitFields);

const rememberFields = ["what", "text", "recordKind", "semanticKey", "quote"];
const requiredForAction = {
	remember: rememberFields,
	repair_goal_memory: [...rememberFields, "correctionQuote"],
	correct: ["what", "text", "quote"],
	forget: ["what"],
	suppress: ["what"],
	withdraw: ["what"],
	record_goal: ["what"],
	goal_list: [],
	goal_set_condition: ["slot", "quote", "criterionIds"],
	goal_clear_condition: ["slot", "quote", "criterionIds"],
	goal_watch_memory: ["slot", "quote", "criterionIds", "memoryRef"],
	goal_register: ["desiredState", "quote"],
	goal_revise: ["slot", "quote"],
	goal_withdraw: ["slot", "quote"],
	goal_release: ["slot", "quote"],
	goal_authorize_mock: ["slot", "quote"],
	goal_revoke_mock: ["slot", "quote"],
	goal_authorize_work: ["slot", "quote", ...permissionKeys],
	goal_revoke_work: ["slot", "quote", ...permitKeys],
} satisfies Record<
	| Exclude<(typeof memoryKinds)[number], "goal">
	| `goal_${(typeof GOAL_ACTIONS)[number]}`
	| "record_goal",
	string[]
>;

const actions = Object.keys(
	requiredForAction,
) as (keyof typeof requiredForAction)[];
const permission = goalFields.shape.workPermission.unwrap().shape;
const permit = goalFields.shape.permit.unwrap().shape;
const flatFields = z.strictObject({
	action: z.enum(actions),
	...requestFields,
	what: requestFields.what.optional(),
	correctionQuote,
	...record.omit({ kind: true }).partial().shape,
	recordKind: record.shape.kind,
	...goalFields.pick({
		slot: true,
		desiredState: true,
		priority: true,
		deadline: true,
		design: true,
		criterionIds: true,
		memoryRef: true,
	}).shape,
	permissionQuote: permission.quote.optional(),
	workspaceRef: permission.workspaceRef.optional(),
	workMode: permission.mode.optional(),
	readablePaths: permission.readablePaths.optional(),
	writablePaths: permission.writablePaths.optional(),
	checkRefs: permission.checkRefs.optional(),
	permitId: permit.id.optional(),
	permitRevision: permit.revision.optional(),
});

export const conversationGoalInputs = {
	record: flatFields
		.pick({ what: true, detail: true })
		.required({ what: true }),
	register: flatFields
		.pick({ desiredState: true, slot: true, priority: true })
		.required({ desiredState: true }),
};

const isRegisteredAction = (action: unknown) =>
	typeof action === "string" && action.startsWith("goal_");

const goalOnly = [...Object.keys(slotFields), ...permissionKeys, ...permitKeys];
const memoryOnly = ["ref", ...Object.keys(recordFields)];

const flatMemory = flatFields.superRefine((args, ctx) => {
	const given = (key: string) => Object.hasOwn(args, key);
	const required = new Set(requiredForAction[args.action]);
	const goal = isRegisteredAction(args.action);
	if (args.action !== "repair_goal_memory" && given("correctionQuote"))
		ctx.addIssue({
			code: "custom",
			path: ["correctionQuote"],
			message: "unexpected",
		});
	for (const key of goal ? memoryOnly : goalOnly)
		if (given(key))
			ctx.addIssue({ code: "custom", path: [key], message: "unexpected" });
	for (const group of goal
		? [permissionKeys, permitKeys]
		: [Object.keys(recordFields)]) {
		if (group.some(given))
			for (const key of goal ? group : ["text"]) required.add(key);
	}
	for (const key of required)
		if (!given(key))
			ctx.addIssue({ code: "custom", path: [key], message: "required" });
});

type Data = Record<string, unknown>;
function objectValue(value: unknown): Data | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Data)
		: undefined;
}

function mapped(
	value: unknown,
	fields: Readonly<Record<string, string>>,
	flatten = false,
): Data {
	const data = objectValue(value);
	return Object.fromEntries(
		Object.entries(fields).flatMap(([wire, internal]) => {
			const [key, dest] = flatten ? [internal, wire] : [wire, internal];
			return data && Object.hasOwn(data, key) ? [[dest, data[key]]] : [];
		}),
	);
}

function restore(input: z.infer<typeof flatFields>) {
	const { action, what, detail, quote, ref } = input;
	const request = { operation: "request", what, detail, quote };
	if (!isRegisteredAction(action)) {
		const memory = mapped(input, recordFields);
		return {
			...request,
			kind: action === "record_goal" ? "goal" : action,
			...(input.correctionQuote
				? { correctionQuote: input.correctionQuote }
				: {}),
			ref,
			...(Object.keys(memory).length ? { memory } : {}),
		};
	}
	const workPermission = mapped(input, permissionFields);
	const permit = mapped(input, permitFields);
	return {
		...request,
		kind: "goal",
		goal: {
			action: action.slice("goal_".length),
			...mapped(input, slotFields),
			...(Object.keys(workPermission).length ? { workPermission } : {}),
			...(Object.keys(permit).length ? { permit } : {}),
		},
	};
}

function decodeFlat<T>(input: unknown, canonical: z.ZodType<T>) {
	const parsed = flatMemory.safeParse(input);
	return parsed.success ? canonical.safeParse(restore(parsed.data)) : parsed;
}

export function parseMemoryInput(input: unknown) {
	const value = objectValue(input);
	if (value?.target === "agent")
		return agentOperation
			.transform((agent): MemoryRequestArgs => ({
				operation: "request",
				kind: agent.action,
				what: agent.what,
				quote: agent.quote,
				agent,
			}))
			.safeParse(input);
	if (!value || !Object.hasOwn(value, "action"))
		return memoryRequest.safeParse(input);
	return isRegisteredAction(value.action)
		? decodeFlat(input, registeredGoalRequest)
		: decodeFlat(input, memoryRequest);
}

/** Null means the conversation's ordinary memory executor owns the call. */
export function parseRegisteredMemoryInput(input: unknown) {
	const value = objectValue(input);
	if (isRegisteredAction(value?.action))
		return { parsed: decodeFlat(input, registeredGoalRequest), flat: true };
	return value?.kind === "goal" && value.goal !== undefined
		? { parsed: registeredGoalRequest.safeParse(input), flat: false }
		: null;
}

/** Project a saved older call for display. Invalid historical calls remain as they were recorded. */
export function memoryArgumentsForHistory(input: unknown): Data | undefined {
	const value = objectValue(input);
	if (value?.operation !== "request") return undefined;
	const parsed =
		parseRegisteredMemoryInput(value)?.parsed ?? parseMemoryInput(value);
	if (!parsed.success) return undefined;
	const args: MemoryArgs = parsed.data;
	const { kind, what, detail, quote, ref, memory, goal } = args;
	return goal
		? {
				action: `goal_${goal.action}`,
				what,
				detail,
				quote,
				...mapped(goal, slotFields, true),
				...mapped(goal.workPermission, permissionFields, true),
				...mapped(goal.permit, permitFields, true),
			}
		: {
				action: kind === "goal" ? "record_goal" : kind,
				what,
				detail,
				quote,
				ref,
				...("correctionQuote" in args
					? { correctionQuote: args.correctionQuote }
					: {}),
				...mapped(memory, recordFields, true),
			};
}

/** Length bounds stay at the host. The prompt needs names, types and which fields the action requires. */
function compactToolSchema(schema: unknown): unknown {
	if (Array.isArray(schema)) return schema.map(compactToolSchema);
	const value = objectValue(schema);
	return value
		? Object.fromEntries(
				Object.entries(value)
					.filter(
						([key]) => !["$schema", "minLength", "maxLength"].includes(key),
					)
					.map(([key, entry]) => [key, compactToolSchema(entry)]),
			)
		: schema;
}

function modelParameters(): Record<string, unknown> {
	const schema = z.toJSONSchema(flatFields);
	// Keep the target and registration requirements visible without repeating every operation's fields in the schema.
	// The flat parser checks the full action requirements and reports the specific fields to repair.
	const groups = [
		{ actions: ["remember"], required: rememberFields },
		{
			actions: ["repair_goal_memory"],
			required: requiredForAction.repair_goal_memory,
		},
		{
			actions: actions.filter(
				(action) => !isRegisteredAction(action) && !savesMemory(action),
			),
			required: ["what"],
		},
		{ actions: ["goal_register"], required: ["desiredState"] },
		{
			actions: actions.filter(
				(action) => isRegisteredAction(action) && action !== "goal_register",
			),
			required: [],
		},
	];
	const branches = groups.map(({ actions, required }) => {
		return {
			type: "object",
			required: ["action", ...required],
			properties: {
				action: { type: "string", enum: actions },
				...Object.fromEntries(required.map((field) => [field, {}])),
			},
		};
	});
	const own = z.toJSONSchema(agentOperation);
	const properties = { ...own.properties, ...schema.properties };
	return compactToolSchema({
		...schema,
		properties,
		allOf: [
			{
				anyOf: [own, ...branches],
			},
		],
	}) as Data;
}

export const MEMORY_REQUEST_TOOL: AgentToolDefinition = {
	name: "memory",
	description: systemContext("dialogue.contexts.local.memory-request", {}),
	parameters: modelParameters(),
};
