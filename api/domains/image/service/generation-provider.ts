import type { imagePlanV3 } from "../../capabilities";
import {
	discoverImageService,
	findServiceTarget,
	type LarmImageGateway,
} from "../../larm";
import type { CloudImageModel, CloudImagePort } from "../contracts/cloud";
import type { z } from "zod";

/** Keep a shorter name from matching inside an API model identifier. */
function mentionsName(request: string, name: string) {
	return new RegExp(
		`(?<![\\w-])(?<![\\w-]\\.)${RegExp.escape(name)}(?![\\w-]|\\.[\\w-])`,
		"i",
	).test(request);
}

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
	const { plan, cloud, signal, originalRequest } = input;
	signal.throwIfAborted();
	const model = plan.model;
	if (input.automaticProvider && model && !mentionsName(originalRequest, model))
		throw new Error("image_model_not_in_request");

	const larmRequested =
		plan.provider === "larm" && mentionsName(originalRequest, "LARM");
	const automatic =
		input.automaticProvider && input.selected !== "larm" && !larmRequested;
	function cloudChoice(choice: CloudImageModel | null | undefined) {
		if (!choice || !cloud)
			throw new Error(
				model ? "cloud_image_model_unregistered" : "cloud_image_unconfigured",
			);
		return { provider: "openai" as const, cloud, choice };
	}
	if (automatic) {
		const namedCloudModel = model ? cloud?.resolve(model) : null;
		const cloudRequested =
			plan.provider === "openai" &&
			(model ||
				mentionsName(originalRequest, "OpenAI") ||
				originalRequest.includes("クラウド"));
		if (input.selected === "openai" || cloudRequested || namedCloudModel)
			return cloudChoice(model ? namedCloudModel : cloud?.resolve());
	}

	const gateway = input.gateway();
	if (automatic) {
		const result = await discoverImageService(gateway, signal);
		if (result.status === "ready")
			return { provider: "larm" as const, gateway, target: result.target };
		return cloudChoice(cloud?.resolve(model));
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
