import { validators } from "../contracts";
import { z } from "zod";

type Json = Record<string, unknown>;

/**
 * A capability revision is immutable and records the hash of its published JSON Schema, so the bytes must not
 * change when zod changes how it writes the same rules. zod 4.6 began writing a closed tuple's length
 * (`items: false`, `minItems`, `maxItems`) and folding a union of bare types into a `type` array; both are put
 * back the way the published revisions were written. Validation itself stays with the zod schema.
 */
export const zSchema = (key: keyof typeof validators) =>
	publishedJsonSchema(validators[key]);

export function publishedJsonSchema(
	schema: z.ZodType,
): z.core.JSONSchema.JSONSchema {
	return unfoldTypes(
		z.toJSONSchema(schema, {
			override: ({ zodSchema, jsonSchema }) => {
				const def = zodSchema._zod.def;
				if (def.type !== "tuple" || !("prefixItems" in jsonSchema)) return;
				if (jsonSchema.items === false) delete jsonSchema.items;
				const { minimum, maximum } = zodSchema._zod.bag as {
					minimum?: unknown;
					maximum?: unknown;
				};
				delete jsonSchema.minItems;
				delete jsonSchema.maxItems;
				if (typeof minimum === "number") jsonSchema.minItems = minimum;
				if (typeof maximum === "number") jsonSchema.maxItems = maximum;
			},
		}) as Json,
	);
}

const one = [
	"items",
	"additionalProperties",
	"propertyNames",
	"not",
	"contains",
];
const many = ["prefixItems", "anyOf", "oneOf", "allOf"];
const named = ["properties", "patternProperties", "$defs", "definitions"];

/** Turns `type: ["a", "b"]` back into `anyOf: [{type: "a"}, {type: "b"}]`, which leads the object as zod wrote it. */
function unfoldTypes(node: Json): Json {
	const out: Json = {};
	if (Array.isArray(node.type))
		out.anyOf = node.type.map((type: unknown) => ({ type }));
	for (const [key, value] of Object.entries(node)) {
		if (key === "type" && Array.isArray(value)) continue;
		out[key] = sub(key, value);
	}
	return out;
}

function sub(key: string, value: unknown): unknown {
	const schema = (v: unknown) =>
		v && typeof v === "object" && !Array.isArray(v)
			? unfoldTypes(v as Json)
			: v;
	if (one.includes(key)) return schema(value);
	if (many.includes(key) && Array.isArray(value)) return value.map(schema);
	if (named.includes(key) && value && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([name, v]) => [name, schema(v)]),
		);
	return value;
}
