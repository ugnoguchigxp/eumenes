import type { imagePlanV3 } from "../../capabilities";
import {
	discoverImageService,
	findServiceTarget,
	type LarmImageGateway,
} from "../../larm";
import type { CloudImagePort } from "../contracts/cloud";
import type { z } from "zod";

/** Intent is carried by the plan. Only the host decides what is currently reachable. */
export async function imageGenerationProvider(input: {
	gateway(): LarmImageGateway;
	cloud?: CloudImagePort;
	plan: z.infer<typeof imagePlanV3>;
	originalRequest: string;
	automaticProvider: boolean;
	selected?: "openai" | "larm";
	signal: AbortSignal;
}) {
	const { plan, cloud, signal } = input;
	const model = plan.model;
	function cloudChoice() {
		if (
			model &&
			!input.originalRequest.toLowerCase().includes(model.toLowerCase())
		)
			throw new Error("image_model_not_in_request");
		const choice = cloud?.resolve(model);
		if (!choice || !cloud)
			throw new Error(
				model ? "cloud_image_model_unregistered" : "cloud_image_unconfigured",
			);
		return { provider: "openai" as const, cloud, choice };
	}
	if (
		input.automaticProvider &&
		input.selected !== "larm" &&
		plan.provider !== "larm" &&
		(plan.provider === "openai" || (model && cloud?.resolve(model)))
	)
		return cloudChoice();

	const gateway = input.gateway();
	if (
		input.automaticProvider &&
		input.selected !== "larm" &&
		plan.provider !== "larm"
	) {
		const result = await discoverImageService(gateway, signal);
		if (result.status === "ready")
			return { provider: "larm" as const, gateway, target: result.target };
		return cloudChoice();
	}
	const catalog = await gateway.catalog(signal);
	signal.throwIfAborted();
	const target = findServiceTarget(
		catalog.targets,
		"media.image.generate",
		"larm.image-generation.v1",
	);
	if (!target?.description?.trim())
		throw new Error("image_service_unavailable");
	return { provider: "larm" as const, gateway, target };
}
