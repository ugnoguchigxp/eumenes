import { test, expect } from "bun:test";
import { z } from "zod";
import { hash, validators } from "../contracts";
import { publishedJsonSchema, zSchema } from "../service/schema";

test("a nullable or a union of bare types stays an anyOf, as the published revisions wrote it", () => {
	const json = publishedJsonSchema(
		z.object({
			favorite: z.boolean().nullable(),
			value: z.union([z.string(), z.number()]).describe("値"),
			list: z.array(z.string().nullable()),
		}),
	) as { properties: Record<string, unknown> };
	expect(json.properties.favorite).toEqual({
		anyOf: [{ type: "boolean" }, { type: "null" }],
	});
	expect(Object.keys(json.properties.value as object)).toEqual([
		"anyOf",
		"description",
	]);
	expect(json.properties.list).toEqual({
		type: "array",
		items: { anyOf: [{ type: "string" }, { type: "null" }] },
	});
});

test("a closed tuple publishes only its items, and a stated length stays", () => {
	const json = publishedJsonSchema(
		z.object({
			at: z.tuple([z.number(), z.number(), z.number()]),
			rest: z.tuple([z.string()], z.number()),
		}),
	) as { properties: Record<string, Record<string, unknown>> };
	expect(json.properties.at).toEqual({
		type: "array",
		prefixItems: [{ type: "number" }, { type: "number" }, { type: "number" }],
	});
	expect(json.properties.rest).toEqual({
		type: "array",
		prefixItems: [{ type: "string" }],
		items: { type: "number" },
	});
});

test("a published revision keeps its schema hash", () => {
	// tool:music.library@2, registered before the zod 4.6 upgrade.
	expect(hash(zSchema("musicPlaybackPlanV2"))).toBe(
		"61fb8097028899133ea7fd3b2a8d2d5e1bcf7783e1b22204d75b3538e581690d",
	);
});

test("capability times accept a time without seconds, as before", () => {
	const at = "2026-12-19T10:30+09:00";
	expect(validators.schedulePrompt.safeParse({ text: "x", at }).success).toBe(
		true,
	);
});
