import { expect, test } from "bun:test";
import { createImageVectorizationClient } from "..";
import { vectorizationOptions } from "../contracts/image-vectorization";
import { isStaticSvg } from "../service/static-svg";
import {
	providerPath,
	providerResult,
	svgFixture,
	vectorizationFixture,
} from "./image-vectorization.fixture";

const dataUri = "data:image/png;base64,iVBORw0KGgo=";
const signal = () => new AbortController().signal;
const defaults = vectorizationOptions.parse({});
const noOpHooks = {
	onConverting: async () => {},
	save: async () => {},
	onRelease: () => {},
};
test.each(["8104", "18104"])(
	"rejects worker port %s as a Control URL",
	(port) => {
		expect(() =>
			createImageVectorizationClient({
				baseUrl: `http://127.0.0.1:${port}`,
				token: "fixture-control",
				audience: "same-host",
			}),
		).toThrow("vectorization_invalid_control");
	},
);
test.each(["same-host", "saaa-desktop"] as const)(
	"discovery, readiness, claim, save and release for %s",
	async (audience) => {
		const f = vectorizationFixture({ audience });
		await f.port.discover(signal());
		expect(f.calls.map((call) => call.method)).toEqual(["GET"]);
		const events: string[] = [];
		await f.port.vectorize(dataUri, defaults, signal(), {
			async onConverting() {
				events.push("converting");
			},
			async save(result) {
				expect(result).toEqual(providerResult);
				expect(f.calls.at(-1)?.path).toBe(providerPath);
				events.push("saved");
			},
			onRelease(confirmed) {
				events.push(confirmed ? "released" : "unconfirmed");
			},
		});
		expect(events).toEqual(["converting", "saved", "released"]);
		expect(
			f.calls.slice(1).map(({ method, path }) => `${method} ${path}`),
		).toEqual([
			"GET /v3/agent-profiles?profile=imageVectorization",
			"POST /v1/agent-connections",
			"GET /v1/agent-connections/a",
			"POST /v1/agent-connections/a/claim",
			"POST /v1/images/vectorize",
			"DELETE /v1/agent-connections/a",
		]);
		expect(f.calls[2]?.body).toMatchObject({
			profile: "imageVectorization",
			providers: ["vectorization"],
			audience,
			ttlSeconds: 600,
			allowFallback: false,
			deploymentPolicy: "existing-only",
		});
		expect(f.calls[4]).toMatchObject({
			auth: "Bearer fixture-control",
			key: null,
			body: { format: "openai-provider-v1", providers: ["vectorization"] },
		});
		expect(f.calls[5]).toMatchObject({
			auth: "Bearer fixture-provider",
			key: null,
			body: {
				model: providerResult.model,
				image: dataUri,
				maxNewTokens: 8192,
				temperature: 0,
			},
		});
		expect(f.calls.at(-1)?.auth).toBe("Bearer fixture-control");
	},
);

test.each([
	[400, "invalid_request", "vectorization_invalid_image"],
	[413, "request_too_large", "vectorization_input_limit"],
	[422, "generation_truncated", "vectorization_truncated"],
	[429, "provider_busy", "provider_busy"],
	[502, "invalid_svg", "vectorization_invalid_response"],
	[504, "generation_timeout", "generation_timeout"],
	[401, "credential_revoked", "vectorization_credential_expired"],
	[409, "connection_idle_released", "connection_idle_released"],
] as const)(
	"HTTP %d %s is classified and released",
	async (status, code, expected) => {
		const f = vectorizationFixture({
			infer: () =>
				Response.json(
					{ error: { code, message: "upstream detail" } },
					{ status },
				),
		});
		await expect(
			f.port.vectorize(dataUri, defaults, signal(), {
				...noOpHooks,
				async save() {
					throw new Error("unexpected_save");
				},
			}),
		).rejects.toThrow(expected);
		expect(f.calls.filter((call) => call.path === providerPath)).toHaveLength(
			1,
		);
		expect(f.calls.at(-1)?.method).toBe("DELETE");
	},
);

test("connection loss is not retried and a new explicit request gets a new connection", async () => {
	let count = 0;
	const f = vectorizationFixture({
		infer() {
			if (++count === 1) throw new TypeError("disconnected");
			return Response.json(providerResult);
		},
	});
	await expect(
		f.port.vectorize(dataUri, defaults, signal(), noOpHooks),
	).rejects.toThrow("vectorization_outcome_unknown");
	expect(count).toBe(1);
	await f.port.vectorize(dataUri, defaults, signal(), noOpHooks);
	expect(count).toBe(2);
	expect(f.calls.filter((c) => c.method === "DELETE")).toHaveLength(2);
	expect(
		new Set(
			f.calls
				.filter((c) => c.path === "/v1/agent-connections")
				.map((c) => c.key),
		).size,
	).toBe(2);
});

test("cancellation collects a late creation ID and releases using an independent signal", async () => {
	const gate = Promise.withResolvers<void>();
	const started = Promise.withResolvers<void>();
	const controller = new AbortController();
	const f = vectorizationFixture({
		async create() {
			started.resolve();
			await gate.promise;
		},
		async release(cleanup) {
			expect(cleanup.aborted).toBe(false);
		},
	});
	const conversion = f.port.vectorize(
		dataUri,
		defaults,
		controller.signal,
		noOpHooks,
	);
	await started.promise;
	controller.abort(new Error("cancelled"));
	gate.resolve();
	await expect(conversion).rejects.toThrow("cancelled");
	expect(f.calls.map((c) => c.method)).toEqual(["GET", "POST", "DELETE"]);
});

test.each([
	{ providerUrl: "http://127.0.0.1:8104", code: "vectorization_invalid_claim" },
	{
		providerUrl: "http://127.0.0.1:18104",
		code: "vectorization_invalid_claim",
	},
	{ providerUrl: "http://192.168.1.20", code: "larm_provider_host_mismatch" },
	{ expired: true, code: "vectorization_credential_expired" },
])(
	"invalid claim is released before inference ($code)",
	async ({ code, ...input }) => {
		const f = vectorizationFixture(input);
		await expect(
			f.port.vectorize(dataUri, defaults, signal(), noOpHooks),
		).rejects.toThrow(code);
		expect(f.calls.some((call) => call.path === providerPath)).toBe(false);
		expect(f.calls.at(-1)?.method).toBe("DELETE");
	},
);

test.each([
	[`${svgFixture}\n<svg/>`, false],
	[svgFixture.replace("</svg>", ""), false],
	[svgFixture.replace("<circle", "<script/><circle"), false],
	[
		svgFixture.replace(
			"<circle",
			'<circle style="fill:url(https://example.invalid/a.svg)"',
		),
		false,
	],
	[svgFixture.replace("<circle", '<circle onload="doSomething()"'), false],
	[svgFixture.replace("<circle", '<use href="#dot"/><circle id="dot"'), true],
	[svgFixture, true],
	// What the parsed tree does not show: a document type, and instructions outside the root.
	[
		`<!DOCTYPE svg [<!ENTITY a "url(https://example.invalid/)">]>${svgFixture.replace("<circle", '<circle fill="&a;"')}`,
		false,
	],
	[
		`<?xml-stylesheet href="https://example.invalid/a.css"?>${svgFixture}`,
		false,
	],
	[`${svgFixture}<?a b?>`, false],
	[`<?xml version="1.0" encoding="UTF-8"?>\n${svgFixture}`, true],
	// Names count by their namespace, whatever the prefix.
	['<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:g/></s:svg>', true],
	[
		'<svg xmlns="http://www.w3.org/2000/svg"><g xmlns="http://www.w3.org/1999/xhtml"/></svg>',
		false,
	],
	['<svg xmlns="http://www.w3.org/2000/svg"><a:g/></svg>', false],
	[
		'<svg xmlns="http://www.w3.org/2000/svg" xmlns:l="http://www.w3.org/1999/xlink"><use l:href="https://example.invalid/"/></svg>',
		false,
	],
	[
		svgFixture.replace("<circle", '<circle fill="&#x75;rl(https://a.invalid)"'),
		false,
	],
	[
		svgFixture.replace("<circle", '<circle __proto__="url(https://a.invalid)"'),
		false,
	],
] as const)("checks the SVG subset (%#)", (svg, valid) =>
	expect(isStaticSvg(svg)).toBe(valid),
);

test("rejects truncated and malformed success responses", async () => {
	for (const [value, error] of [
		[{ ...providerResult, truncated: true }, "vectorization_truncated"],
		[{ ...providerResult, svg: "<svg>" }, "vectorization_invalid_response"],
	] as const) {
		const f = vectorizationFixture({ infer: () => Response.json(value) });
		await expect(
			f.port.vectorize(dataUri, defaults, signal(), noOpHooks),
		).rejects.toThrow(error);
		expect(f.calls.at(-1)?.method).toBe("DELETE");
	}
});
