import { expect, test } from "bun:test";
import type { LarmImageGateway } from "../../larm";
import type { CloudImagePort } from "../contracts/cloud";
import { imageGenerationProvider } from "../service/generation-provider";

const model = "fixture-detail";
const choice = { model, epoch: 0, connectionId: crypto.randomUUID() };
const plan = {
	action: "generate",
	title: "絵",
	description: "",
	prompt: "illustration",
	width: 512,
	height: 512,
	format: "png",
	seed: 0,
} as const;

test("the cloud detail model requires an explicit reference and uses that saved model", async () => {
	const cloud: CloudImagePort = {
		resolve: (name) => (name === model ? choice : null),
		current: () => true,
		generate: async () => {
			throw new Error("unexpected generation");
		},
	};
	const run = (originalRequest: string) =>
		imageGenerationProvider({
			gateway: () => {
				throw new Error("unexpected LARM request");
			},
			cloud,
			originalRequest,
			automaticProvider: true,
			plan: { ...plan, model },
			signal: new AbortController().signal,
		});
	expect(await run(`${model.toUpperCase()}で描いて`)).toMatchObject({
		provider: "openai",
		choice,
	});
	for (const request of ["イラストを描いて", `${model}-previewで描いて`])
		await expect(run(request)).rejects.toThrow("image_model_not_in_request");
});

test("an unknown explicit cloud model is refused before either service is called", async () => {
	await expect(
		imageGenerationProvider({
			gateway: () => {
				throw new Error("unexpected LARM request");
			},
			originalRequest: "OpenAI の unregistered で描いて",
			automaticProvider: true,
			plan: { ...plan, provider: "openai", model: "unregistered" },
			signal: new AbortController().signal,
		}),
	).rejects.toThrow("cloud_image_model_unregistered");
});

test("a planner-only cloud override cannot bypass a LARM authentication rejection", async () => {
	const gateway = {
		catalog: async () => ({
			targets: [],
			errors: ["all: larm_http_401"],
			discoveredAt: 0,
		}),
	} as unknown as LarmImageGateway;
	await expect(
		imageGenerationProvider({
			gateway: () => gateway,
			originalRequest: "描いて",
			automaticProvider: true,
			plan: { ...plan, provider: "openai" },
			signal: new AbortController().signal,
		}),
	).rejects.toThrow("larm_http_401");
});
