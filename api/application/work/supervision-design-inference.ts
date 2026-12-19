import type { DesignInference } from "eumenes-agency/agenda/runtime";
import { z } from "zod";
import {
	agentControl,
	agentSystemMessage,
	type ControlVerificationInference,
} from "../../domains/inference";
import type { SqliteStore } from "../../infrastructure/sqlite";

const designReferences = z.object({
	notes: z.array(z.object({ id: z.string() })),
	memory: z.array(z.object({ id: z.string() })),
});

export function supervisionDesignInference(
	store: Pick<SqliteStore, "read" | "write">,
	inference: ControlVerificationInference,
): DesignInference {
	return async ({ instructions, data, schema, signal }) => {
		if (
			!inference.captureUserControlInTransaction ||
			!inference.executeControl ||
			!inference.validateReceiptInTransaction
		)
			throw new Error("supervision_inference_unavailable");
		const { notes, memory } = designReferences.parse(JSON.parse(data));
		const citations = [
			...notes.map(({ id }) => `note:${id}`),
			...memory.map(({ id }) => `memory:${id}`),
		];
		const outputSchema = schema.toJSONSchema();
		const sourceSchema = citations.length
			? z.array(z.enum(citations))
			: z.array(z.string()).max(0);
		const { $schema: _draft, ...sources } = z.toJSONSchema(sourceSchema);
		const control = agentControl({
			profile: instructions,
			skills: [],
			rules: "",
			tools: [],
			outputSchema: {
				...outputSchema,
				properties: { ...outputSchema.properties, sources },
			},
		});
		const messages = [
			agentSystemMessage(control),
			{ role: "user" as const, content: data },
		];
		const requestId = await store.write((db) => {
			signal.throwIfAborted();
			return inference.captureUserControlInTransaction!(db, {
				subject: `development-supervision:design-${crypto.randomUUID()}`,
				deadline: Date.now() + 120_000,
				maxOutputTokens: 4_000,
				structuredOutput: true,
				route: "subagent",
			});
		});
		const receipt = await inference.executeControl(
			requestId,
			messages,
			signal,
			control,
		);
		if (
			!store.read((db) => inference.validateReceiptInTransaction!(db, receipt))
		)
			throw new Error("supervision_design_receipt_invalid");
		return typeof receipt.value === "string"
			? JSON.parse(receipt.value)
			: receipt.value;
	};
}
