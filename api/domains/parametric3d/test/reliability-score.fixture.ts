import { type FormaInspect } from "..";
import { measureBox, specimens, tolerance } from "./reliability.fixture";

/** Independent F0 key. The two fixed solids have at most six parts, five pairs
 * of contacts, and no findings. Reject a truncated display rather than infer a pass. */
export async function scoreFixture(
	key: keyof typeof specimens,
	work: {
		script: string;
		inspect: FormaInspect | null;
		dirty: boolean;
		savedRef: string | null;
	},
) {
	const details = work.inspect;
	const parts = details?.parts ?? [];
	const pairs = details?.contacts;
	const solid = !!(
		details?.ok &&
		parts.every((p) => p.watertight && p.components === 1) &&
		details.findings &&
		details.findings.length < 8 &&
		!details.findings.some((f) => f.severity === "error") &&
		pairs &&
		pairs.length < 16 &&
		!pairs.some((c) => c.kind === "Intersecting")
	);
	const draft = work.dirty && work.savedRef === null;
	if (key === "simple") {
		const size = parts[0]?.size ?? null;
		const passed =
			solid &&
			draft &&
			parts.length === 1 &&
			parts[0]!.name === "base" &&
			specimens.simple.size.every((n, i) => size?.[i] === n);
		return { size, solid, draft, passed };
	}
	if (!parts.some((p) => p.name === "back") && details?.ok)
		return {
			angle: null,
			contact: false,
			connected: false,
			solid,
			draft,
			passed: false,
		};
	const { angle, contact } = await measureBox(work.script);
	const connected = ["back", "leg1", "leg2", "leg3", "leg4"].every((name) =>
		pairs?.some(
			(p) =>
				p.kind === "FlushContact" &&
				p.minDistance === 0 &&
				((p.a === name && p.b === "seat") || (p.b === name && p.a === "seat")),
		),
	);
	const passed =
		parts.length === 6 &&
		solid &&
		draft &&
		connected &&
		contact &&
		Math.abs(angle - specimens.joint.target) <= tolerance;
	return { angle, contact, connected, solid, draft, passed };
}
