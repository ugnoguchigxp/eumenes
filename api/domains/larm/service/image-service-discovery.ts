import { code } from "./playground-http";
import type { LarmImageGateway } from "./playground";
import { findServiceTarget } from "./playground-select";

const offline = new Set([
	"network_unavailable",
	"deadline_exceeded",
	"larm_base_url_unconfigured",
]);

/** The caller may only switch providers before a generation request has been sent. */
export async function discoverImageService(
	gateway: Pick<LarmImageGateway, "catalog">,
	signal: AbortSignal,
) {
	let catalog: Awaited<ReturnType<LarmImageGateway["catalog"]>>;
	try {
		catalog = await gateway.catalog(
			AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
		);
	} catch (error) {
		signal.throwIfAborted();
		const reason = code(error);
		if (offline.has(reason)) return { status: "offline" as const, reason };
		throw new Error(reason);
	}
	signal.throwIfAborted();
	const target = findServiceTarget(
		catalog.targets,
		"media.image.generate",
		"larm.image-generation.v1",
	);
	if (target?.description?.trim()) return { status: "ready" as const, target };
	if (target) throw new Error("image_service_description_missing");
	const reasons = catalog.errors.map(
		(entry) => entry.split(": ").at(-1) ?? entry,
	);
	const refusal = reasons.find((reason) => !offline.has(reason));
	if (refusal) throw new Error(code(new Error(refusal)));
	return {
		status: reasons.length ? ("offline" as const) : ("unsupported" as const),
	};
}
