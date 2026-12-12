import { z } from "zod";
import type { FormaExecutor } from "../contracts";

export const vector = z.tuple([z.number(), z.number(), z.number()]);
// Check completeness before projecting the shorter display names, contacts and findings.
const observation = z.object({
	ok: z.literal(true),
	text: z.string(),
	parts: z.record(
		z.string(),
		z.object({
			bbox_min: vector,
			bbox_max: vector,
			size: vector,
			components: z.number().int().positive(),
			watertight: z.boolean(),
		}),
	),
	lint: z.object({
		contacts: z.array(
			z.object({
				a: z.string(),
				b: z.string(),
				kind: z.enum(["FlushContact", "Intersecting", "NearGap"]),
				min_distance: z.number(),
			}),
		),
		findings: z.array(
			z.object({ severity: z.enum(["warn", "error"]), code: z.string() }),
		),
	}),
});
export type Scene = z.infer<typeof observation>;

export function measureScene(
	executor: FormaExecutor,
	script: string,
	deadline: number,
) {
	if (!script || Date.now() >= deadline) return;
	const parsed = observation.safeParse(executor.observe?.(script, deadline));
	return parsed.success && Date.now() < deadline ? parsed.data : undefined;
}

// Keep user-authored queries separate from the host's measurements, including
// when their text or heights coincide. Never consult the clipped UI list.
export function sectionQueries(
	executor: FormaExecutor,
	script: string,
	scene: Scene,
	target: string,
	heights: number[],
	deadline: number,
) {
	const sections = heights.map((z) => `section(${target}, ${z})`);
	const cuts = measureScene(
		executor,
		[script, ...sections].join("\n"),
		deadline,
	);
	if (!cuts) return null;
	const queries = (s: Scene) =>
		s.text
			.split("\n")
			.filter((l) => l.startsWith("query: "))
			.map((l) => l.slice(7));
	const before = queries(scene),
		after = queries(cuts);
	if (
		after.length !== before.length + heights.length ||
		before.some((q, i) => q !== after[i])
	)
		return null;
	return after.slice(before.length);
}
