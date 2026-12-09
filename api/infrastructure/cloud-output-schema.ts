import { mapJsonSchema } from "./json-schema";

type Schema = Record<string, unknown>;
const nullSchema = { type: "null" };

function properties(schema: Schema) {
	return schema.properties as Record<string, Schema> | undefined;
}

function required(schema: Schema) {
	return new Set((schema.required ?? []) as string[]);
}

function alternatives(schema: Schema): Schema[] {
	const branches = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
	return branches ? branches.flatMap(alternatives) : [schema];
}

function acceptsNull(schema: Schema) {
	return alternatives(schema).some(({ type }) => type === "null");
}

function object(fields: Record<string, Schema>): Schema {
	return {
		type: "object",
		properties: fields,
		required: Object.keys(fields),
		additionalProperties: false,
	};
}

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matchingObject(schema: Schema, value: Record<string, unknown>) {
	return alternatives(schema).find((branch) => {
		const fields = properties(branch);
		return (
			fields &&
			Object.keys(value).every((key) => Object.hasOwn(fields, key)) &&
			[...required(branch)].every((key) => Object.hasOwn(value, key))
		);
	});
}

const clearValue = object({ clear: { type: "boolean", const: true } });

function optionalField(field: Schema): Schema {
	if (!acceptsNull(field)) return { anyOf: [field, nullSchema] };
	return {
		description: `${field.description ?? ""}省略は null、値を消去するときは {"clear":true} を返します。`,
		anyOf: [
			...alternatives(field).filter(({ type }) => type !== "null"),
			nullSchema,
			clearValue,
		],
	};
}

function unpack(schema: Schema, value: unknown): unknown {
	if (
		typeof value === "string" &&
		schema.type === "object" &&
		!properties(schema)
	) {
		try {
			return JSON.parse(value);
		} catch {
			return value;
		}
	}
	if (Array.isArray(value) && schema.items)
		return value.map((item) => unpack(schema.items as Schema, item));
	if (!record(value)) return value;
	const shape = matchingObject(schema, value);
	if (!shape) return value;
	const fields = properties(shape)!;
	const mandatory = required(shape);
	return Object.fromEntries(
		Object.entries(value).flatMap(([key, item]) => {
			const field = fields[key]!;
			if (mandatory.has(key)) return [[key, unpack(field, item)]];
			if (item === null) return [];
			if (
				acceptsNull(field) &&
				record(item) &&
				Object.keys(item).length === 1 &&
				item.clear === true
			)
				return [[key, null]];
			return [[key, unpack(field, item)]];
		}),
	);
}

/** Opt-in wire format for a closed Zod object or its disjoint object variants.
 * Required nullable fields keep their value. Optional fields use null for omission,
 * with an explicit clear operation when null is itself a valid value. Callers validate the unpacked result.
 */
export function strictCloudOutput(schema: Schema) {
	const strict = mapJsonSchema(schema, (node) => {
		const {
			$schema: _dialect,
			minLength: _minLength,
			maxLength: _maxLength,
			oneOf,
			...shape
		} = node;
		if (oneOf) return { ...shape, anyOf: oneOf };
		if (shape.type !== "object") return shape;
		const fields = properties(shape);
		if (!fields)
			return {
				type: "string",
				description: `JSON オブジェクトを文字列で入れます。${shape.description ?? ""}`,
			};
		const mandatory = required(shape);
		return {
			...shape,
			...object(
				Object.fromEntries(
					Object.entries(fields).map(([key, field]) => [
						key,
						mandatory.has(key) ? field : optionalField(field),
					]),
				),
			),
		};
	}) as Schema;
	return {
		schema: {
			...object({ result: strict }),
			description:
				'回答を result に入れます。省略する欄は null にします。値の消去を表す clear がある欄では、実際に値を消す場合だけ {"clear":true} を返します。',
		},
		unpack(value: unknown) {
			return record(value) &&
				Object.keys(value).length === 1 &&
				Object.hasOwn(value, "result")
				? unpack(schema, value.result)
				: value;
		},
	};
}
