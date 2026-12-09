import { expect, test } from "bun:test";
import { z } from "zod";
import { strictCloudOutput } from "./cloud-output-schema";

test("the strict wire format preserves a missing branch and a branch explicitly set to null", () => {
	const output = z.strictObject({
		nodes: z.array(
			z.union([
				z.discriminatedUnion("kind", [
					z.strictObject({
						kind: z.literal("condition"),
						yes: z.string().nullable(),
					}),
					z.strictObject({ kind: z.literal("answer"), response: z.string() }),
				]),
				z.strictObject({
					id: z.string(),
					yes: z.string().nullable().optional(),
					no: z.string().nullable().optional(),
				}),
			]),
		),
		arguments: z.record(z.string(), z.unknown()).optional(),
	});
	const cloud = strictCloudOutput(z.toJSONSchema(output));
	const schema = JSON.stringify(cloud.schema);
	expect(schema).toContain('"required":["nodes","arguments"]');
	expect(schema).toContain('"required":["id","yes","no"]');
	expect(schema).not.toContain('"oneOf"');
	const unpacked = cloud.unpack({
		result: {
			nodes: [
				{ id: "root", yes: null, no: { clear: true } },
				{ kind: "condition", yes: null },
			],
			arguments: '{"example":null}',
		},
	});
	const expected: z.infer<typeof output> = {
		nodes: [
			{ id: "root", no: null },
			{ kind: "condition", yes: null },
		],
		arguments: { example: null },
	};
	expect(output.parse(unpacked)).toEqual(expected);
	expect(cloud.unpack(expected)).toBe(expected);
});

test("cloud wire decoding leaves unknown fields for the caller's strict validation", () => {
	const output = z.strictObject({
		reply: z.string(),
		preface: z.string().optional(),
	});
	const cloud = strictCloudOutput(z.toJSONSchema(output));
	const result = { reply: "返信", preface: null };
	expect(output.parse(cloud.unpack({ result }))).toEqual({ reply: "返信" });
	expect(
		output.safeParse(cloud.unpack({ result: { ...result, wrongField: null } }))
			.success,
	).toBe(false);
	expect(
		output.safeParse(cloud.unpack({ result, wrongField: null })).success,
	).toBe(false);
});
