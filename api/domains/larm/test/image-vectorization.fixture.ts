import { createImageVectorizationClient } from "..";
import {
	vectorizationProtocol,
	type VectorizationResponse,
} from "../contracts/image-vectorization";

export const svgFixture =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 96"><circle cx="32" cy="48" r="12"/><text x="8" y="86">確認</text></svg>';
export const providerResult: VectorizationResponse = {
	contractVersion: vectorizationProtocol,
	model: "claimed-fixture-model",
	modelRevision: "a".repeat(40),
	svg: svgFixture,
	image: { width: 32, height: 32, orientation: "exif-normalized" },
	truncated: false,
	usage: { inputTokens: 10, outputTokens: 20 },
	timings: {
		preprocessMs: 1,
		inferenceMs: 4,
		promptMs: 1,
		generationMs: 3,
		tokensPerSecond: 8,
		totalMs: 5,
	},
	execution: {
		backend: "fixture",
		llmDevice: "device",
		visionDevice: "device",
		quantization: "test",
		projector: "test",
		imageSize: 32,
		flashAttention: true,
		visionFlashAttention: false,
	},
};
const address = "http://127.0.0.1:8500";
export const providerPath = "/v1/images/vectorize";
const profile = "fixture-vectorization-profile";
const connection = "/v1/agent-connections/a";
const advertised = {
	name: "vectorization",
	protocol: vectorizationProtocol,
	capability: "image.vectorize",
	model: "discovered-fixture-model",
	endpoint: providerPath,
};
export function vectorizationFixture(
	options: {
		infer?(signal: AbortSignal): Promise<Response> | Response;
		create?(): Promise<void>;
		release?(signal: AbortSignal): Promise<void>;
		providerUrl?: string;
		expired?: boolean;
		audience?: "saaa-desktop" | "same-host";
	} = {},
) {
	const calls: {
		path: string;
		method: string;
		auth: string | null;
		body: unknown;
		key: string | null;
	}[] = [];
	const audience = options.audience ?? "saaa-desktop";
	const transport = (async (input, params) => {
		const url = new URL(String(input));
		const method = params?.method ?? "GET";
		const headers = new Headers(params?.headers);
		calls.push({
			path: url.pathname + url.search,
			method,
			auth: headers.get("Authorization"),
			body: params?.body ? JSON.parse(String(params.body)) : null,
			key: headers.get("Idempotency-Key"),
		});
		if (url.pathname === "/v3/agent-profiles")
			return Response.json({
				contractVersion: "agent-connection.v3",
				requestedProfile: "imageVectorization",
				catalogRevision: "fixture-revision",
				profiles: [{ id: profile, providers: [advertised] }],
			});
		if (url.pathname === providerPath)
			return options.infer
				? await options.infer(params!.signal!)
				: Response.json(providerResult);
		if (method === "DELETE") {
			await options.release?.(params!.signal!);
			return new Response(null, { status: 204 });
		}
		if (url.pathname.endsWith("/claim")) {
			const expiresAt = new Date(
				Date.now() + (options.expired ? -1000 : 600_000),
			).toISOString();
			const baseUrl = `${options.providerUrl ?? address}/v1`;
			return Response.json({
				id: "a",
				status: "ready",
				audience,
				expiresAt,
				providers: [
					{
						...advertised,
						apiStyle: "larm-image-vectorization",
						model: providerResult.model,
						endpoint: `${options.providerUrl ?? address}${providerPath}`,
						baseUrl,
						credential: {
							type: "bearer",
							token: "fixture-provider",
							expiresAt,
						},
						configuration: {
							kind: "larm-image-vectorization-provider-v1",
							fields: { daemonURL: baseUrl, model: providerResult.model },
						},
					},
				],
			});
		}
		const creating = url.pathname === "/v1/agent-connections";
		if (creating) await options.create?.();
		if (creating || url.pathname === connection)
			return Response.json(
				{
					id: "a",
					agentProfile: profile,
					catalogRevision: "fixture-revision",
					status: creating ? "probing" : "ready",
					providers: [
						{
							...advertised,
							claimable: !creating,
							readiness: creating ? "probing" : "ready",
						},
					],
				},
				{ status: creating ? 202 : 200 },
			);
		return new Response(null, { status: 404 });
	}) as typeof fetch;
	const port = createImageVectorizationClient({
		baseUrl: address,
		token: "fixture-control",
		fetch: transport,
		pollMs: 1,
		audience,
	});
	return { port, calls };
}
