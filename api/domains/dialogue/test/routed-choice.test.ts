import { expect, test } from "bun:test";
import { z } from "zod";
import {
	kakudoConstraintCheckInput,
	kakudoFermiInput,
	kakudoInformationValueInput,
	kakudoSloScenariosInput,
	kakudoSystemEstimateInput,
	kakudoWorkloadEstimateInput,
} from "../../capabilities";
import {
	fillMessages,
	fillSchema,
	parseChoice,
	strictChoiceSchema,
	strictInputs,
	type ChoiceCandidate,
} from "../service/routed-choice";

/**
 * Argument extraction for the toolchain the conversation chose: a
 * hand-over refers only to the resources `## State` names (the schema offers those `a<n>` and no other text, and a
 * turn that names none has no `refs` to fill), names its target, and reaches a cloud provider in strict form.
 */
const MUSIC: ChoiceCandidate = {
	id: "music",
	title: "曲を作る",
	execution: "task",
};
const refsOf = (schema: Record<string, unknown>) =>
	(
		schema.anyOf as Array<{
			properties: {
				choice: { enum: string[] };
				refs?: Record<string, unknown>;
			};
		}>
	).find((branch) => branch.properties.choice.enum[0] === MUSIC.id)!.properties
		.refs;

test("a hand-over's refs are the named resources; with none named the branch has no refs", () => {
	expect(refsOf(fillSchema(MUSIC, { resources: ["a3", "a4"] }))).toEqual({
		type: "array",
		maxItems: 8,
		items: { type: "string", enum: ["a3", "a4"] },
	});
	expect(refsOf(fillSchema(MUSIC, { resources: [] }))).toBeUndefined();
});

test("a toolchain with saved items always names its target: new first, then the items; the system says when each", () => {
	const studio: ChoiceCandidate = {
		id: "ui.compose",
		title: "UI自由制作",
		execution: "session",
		targets: [{ ref: "item-1", label: "保存済み1" }],
	};
	const [system] = fillMessages({
		style: "丁寧",
		routed: {
			memory: null,
			earlier: [],
			state: "## State\n今: 10-31（金）00:21",
			previousReply: null,
			asked: null,
			resources: [],
			switching: null,
		},
		candidate: studio,
		utterance: "イヤホンのランディングページを作ってみて",
	});
	expect(system!.content).toContain(
		"target は、新しく作る依頼なら new を選びます。今の発言が保存済みの作品を直す・続けると言っているときだけ、その作品を選びます。",
	);
	const branch = (
		fillSchema(studio, { resources: [] }).anyOf as Array<{
			required: string[];
			properties: Record<string, { enum?: string[] }>;
		}>
	).find((b) => b.properties.choice?.enum?.[0] === "ui.compose")!;
	expect(branch.required).toContain("target");
	expect(branch.properties.target!.enum).toEqual(["new", "item-1"]);
});

/** Where a schema breaks a cloud provider's strict structured output: the paths of the broken points. */
function strictBreaks(schema: Record<string, unknown>, path = "$"): string[] {
	const breaks: string[] = [];
	for (const key of ["minLength", "maxLength", "maxItems", "minItems"])
		if (key in schema) breaks.push(`${path}.${key}`);
	if (Array.isArray(schema.anyOf))
		(schema.anyOf as Array<Record<string, unknown>>).forEach((s, i) =>
			breaks.push(...strictBreaks(s, `${path}.anyOf[${i}]`)),
		);
	const types = [schema.type].flat();
	if (types.includes("object")) {
		const properties = (schema.properties ?? {}) as Record<
			string,
			Record<string, unknown>
		>;
		if (schema.additionalProperties !== false)
			breaks.push(`${path}.additionalProperties`);
		if (
			JSON.stringify([...((schema.required as string[]) ?? [])].sort()) !==
			JSON.stringify(Object.keys(properties).sort())
		)
			breaks.push(`${path}.required`);
		for (const [key, field] of Object.entries(properties))
			breaks.push(...strictBreaks(field, `${path}.${key}`));
	}
	if (types.includes("array") && schema.items)
		breaks.push(
			...strictBreaks(schema.items as Record<string, unknown>, `${path}[]`),
		);
	return breaks;
}

test("a cloud provider gets the fill in strict form: one object, every field required and nullable, no ranges; the host reads it back", () => {
	const weather: ChoiceCandidate = {
		id: "weather",
		title: "天気",
		execution: "instant",
		inputs: {
			type: "object",
			properties: { place: { type: "string", minLength: 1 } },
			required: ["place"],
		},
	};
	const strict = strictChoiceSchema(fillSchema(weather, { resources: ["a2"] }));
	expect(strict.anyOf).toBeUndefined();
	expect(strictBreaks(strict)).toEqual([]);
	const properties = strict.properties as Record<
		string,
		Record<string, unknown>
	>;
	expect(properties.choice).toEqual({
		type: "string",
		enum: ["none", "ask", "weather"],
	});
	// A toolchain's inputs keep their named fields, so the provider holds the answer to them (a bare value in their
	// place is not a valid answer); the bounds stay the toolchain's own check.
	expect(properties.inputs).toEqual({
		anyOf: [
			{
				type: "object",
				additionalProperties: false,
				required: ["place"],
				properties: { place: { type: "string" } },
			},
			{ type: "null" },
		],
	});
	// The answer fills every field: the nulls are dropped and the inputs read back into their object.
	expect(
		parseChoice(
			JSON.stringify({
				choice: "weather",
				inputs: JSON.stringify({ place: "鎌倉" }),
				say: null,
			}),
		),
	).toEqual({ choice: "weather", inputs: { place: "鎌倉" } });
});

test("nullable input properties keep their named fields, including objects inside arrays", () => {
	const inputs = strictChoiceSchema(
		fillSchema(
			{
				id: "estimate",
				title: "工数見積",
				execution: "instant",
				inputs: {
					type: "object",
					properties: {
						items: {
							type: "array",
							items: {
								type: "object",
								properties: {
									label: { type: "string" },
									count: { anyOf: [{ type: "integer" }, { type: "null" }] },
								},
								required: ["label"],
							},
						},
					},
					required: ["items"],
				},
			},
			{ resources: [] },
		),
	).properties as Record<string, unknown>;
	expect(inputs.inputs).toEqual({
		anyOf: [
			{
				type: "object",
				additionalProperties: false,
				required: ["items"],
				properties: {
					items: {
						type: "array",
						items: {
							type: "object",
							additionalProperties: false,
							required: ["label", "count"],
							properties: {
								label: { type: "string" },
								count: { type: ["integer", "null"] },
							},
						},
					},
				},
			},
			{ type: "null" },
		],
	});
	expect(
		parseChoice(
			JSON.stringify({
				choice: "estimate",
				inputs: {
					items: [
						{ label: "CSV", count: null },
						{ label: "API", count: 2 },
					],
				},
			}),
		),
	).toEqual({
		choice: "estimate",
		inputs: { items: [{ label: "CSV" }, { label: "API", count: 2 }] },
	});
});

test("strict inputs: a field the answer may leave out is required and nullable, and its null is dropped; inputs with no named field go as JSON text", () => {
	const history: ChoiceCandidate = {
		id: "read_history",
		title: "会話の記録",
		execution: "read",
		inputs: {
			type: "object",
			properties: {
				query: { type: "string", minLength: 1, description: "探す語" },
				speaker: { type: "string", enum: ["user", "assistant"] },
				count: { type: "integer", minimum: 1, maximum: 5 },
				names: {
					type: "array",
					minItems: 1,
					items: { type: "string", maxLength: 60 },
				},
			},
			required: ["names"],
			additionalProperties: false,
		},
	};
	const strict = strictChoiceSchema(fillSchema(history, { resources: [] }));
	expect(strictBreaks(strict)).toEqual([]);
	const inputs = (
		strict.properties as Record<
			string,
			{ anyOf: Array<Record<string, unknown>> }
		>
	).inputs!.anyOf[0]!;
	expect(inputs.required).toEqual(["query", "speaker", "count", "names"]);
	expect(inputs.properties).toEqual({
		query: { type: ["string", "null"], description: "探す語" },
		speaker: { type: ["string", "null"], enum: ["user", "assistant", null] },
		count: { type: ["integer", "null"] },
		names: { type: "array", items: { type: "string" } },
	});
	expect(
		parseChoice(
			JSON.stringify({
				choice: "read_history",
				inputs: { query: null, speaker: "user", count: null, names: ["旅行"] },
			}),
		),
	).toEqual({
		choice: "read_history",
		inputs: { speaker: "user", names: ["旅行"] },
	});
	// Inputs that name no field (any object) can not be held strictly: they stay the JSON text of their object.
	const open: ChoiceCandidate = {
		id: "open",
		title: "自由な欄",
		execution: "instant",
	};
	const text = (
		strictChoiceSchema(fillSchema(open, { resources: [] }))
			.properties as Record<string, Record<string, unknown>>
	).inputs!;
	expect(text.type).toEqual(["string", "null"]);
});

test("the supported read asks only after it can resolve the argument or search for the missing fact", () => {
	const forecast: ChoiceCandidate = {
		id: "forecast",
		title: "予報",
		execution: "instant",
		inputs: {
			type: "object",
			properties: { place: { type: "string" }, day: { type: "string" } },
			required: ["place", "day"],
		},
		memoryInputs: { revisionId: "toolchain:forecast@1", fields: ["place"] },
	};
	const routed = { resources: [] };
	const choices = (memory: {
		lookup: boolean;
		refs: string[];
		afterLookup?: boolean;
	}) =>
		(
			strictChoiceSchema(fillSchema(forecast, routed, memory)).properties as {
				choice: { enum: string[] };
			}
		).choice.enum;
	expect(choices({ lookup: true, refs: ["fact_1"] })).toEqual([
		"none",
		"forecast",
		"lookup_memory",
		"use_memory",
	]);
	expect(
		choices({ lookup: false, refs: ["fact_1"], afterLookup: true }),
	).toEqual(["none", "ask", "use_memory"]);
	expect(
		parseChoice(
			JSON.stringify({
				choice: "ask",
				say: "どの地域ですか？",
				knownInputs: { place: null, day: null },
			}),
		),
	).toEqual({ choice: "ask", say: "どの地域ですか？" });
});

test("all 6 new kakudo input schemas convert cleanly via strictInputs()", () => {
	const schemas = [
		["fermi", kakudoFermiInput],
		["informationValue", kakudoInformationValueInput],
		["constraints", kakudoConstraintCheckInput],
		["sloScenarios", kakudoSloScenariosInput],
		["workload", kakudoWorkloadEstimateInput],
		["systemEstimate", kakudoSystemEstimateInput],
	] as const;
	for (const [name, schema] of schemas) {
		const { $schema: _, ...json } = z.toJSONSchema(schema) as Record<
			string,
			unknown
		>;
		const strict = strictInputs(json);
		expect(strict, `${name} should produce strictInputs`).not.toBeNull();
	}
});
