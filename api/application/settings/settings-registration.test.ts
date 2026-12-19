import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { workersSettingsFixture } from "./workers-ai-settings.fixture";

test("publishes chat model selection without changing saved settings or historical artifacts", async () => {
	const h = await workersSettingsFixture();
	const bundle = (name: string) =>
		JSON.parse(
			readFileSync(
				new URL(
					`../../domains/capabilities/bundles/${name}.bundle.json`,
					import.meta.url,
				),
				"utf8",
			),
		);
	const register = (input: unknown) =>
		h.store.write((db) =>
			h.caps.importBundleInTransaction(db, input, h.host()),
		);
	try {
		expect((await register(bundle("settings.speech-voice"))).issues).toEqual(
			[],
		);
		const settings = h.settings.get();
		const artifact = (id: string) =>
			h.store.read((db) => h.caps.documentInTransaction(db, id));
		const historicalIds = [
			"artifact:settings.ai-connections@11",
			"artifact:settings.voice-input@14",
		];
		const previous = historicalIds.map(artifact);
		const latest = bundle("settings.voice-and-model-selection");
		for (let pass = 0; pass < 2; pass++)
			expect((await register(latest)).issues).toEqual([]);
		expect(h.ledger.artifacts().map((a) => a.artifactRevisionId)).toEqual(
			expect.arrayContaining([
				"artifact:settings.ai-connections@14",
				"artifact:settings.voice-input@15",
			]),
		);
		expect(historicalIds.map(artifact)).toEqual(previous);
		expect(h.settings.get()).toEqual(settings);
	} finally {
		await h.close();
	}
});

test("unsaved-row registration upgrades the existing screen without rewriting it and refuses credential previews", async () => {
	const h = await workersSettingsFixture(false, 7);
	try {
		const before = h.store.read((db) =>
			h.caps.documentInTransaction(db, "artifact:settings.ai-connections@7"),
		);
		const register = (bundle: unknown, dryRun = false) =>
			h.store.write((db) =>
				h.caps.importBundleInTransaction(db, bundle, h.host(), { dryRun }),
			);
		expect((await register(h.bundle)).issues).toEqual([]);
		expect((await register(h.bundle)).issues).toEqual([]);
		expect(
			h.store.read((db) =>
				h.caps.documentInTransaction(db, "artifact:settings.ai-connections@7"),
			),
		).toEqual(before);
		expect(
			h.ledger
				.artifacts()
				.some(
					(a) => a.artifactRevisionId === "artifact:settings.ai-connections@11",
				),
		).toBe(true);
		for (const [field, code] of [
			["apiKey", "permission"],
			["unknown", "schema_mismatch"],
		]) {
			const bundle = structuredClone(h.bundle);
			const screen = bundle.artifacts.find(
				(a: { id: string; revision: number }) =>
					a.id === "settings.ai-connections" && a.revision === 11,
			);
			screen.revision = 12;
			screen.collections.find(
				(c: { source: string }) => c.source === "settings-connections",
			).create.preview.label = field;
			const result = await register(bundle, true);
			expect(
				result.issues.some(
					(i) => i.code === code && i.path.includes("preview"),
				),
			).toBe(true);
		}
	} finally {
		await h.close();
	}
});

test("registration rejects bad input without writes and saves the corrected connection through HTTP", async () => {
	const h = await workersSettingsFixture();
	try {
		const connectionId = crypto.randomUUID();
		const submit = (accountId: string, token?: string) =>
			h.app.request("/api/toolchain-actions", {
				method: "POST",
				headers: {
					authorization: "Bearer fixture-workers-api-browser-token",
					"content-type": "application/json",
				},
				body: JSON.stringify({
					version: 1,
					eventId: crypto.randomUUID(),
					eventCreatedAt: new Date().toISOString(),
					eventExpiresAt: new Date(Date.now() + 60_000).toISOString(),
					artifactId: "registration-test",
					artifactRevisionId: "artifact:settings.ai-connections@11",
					source: "settings-ai",
					sourceRevision: h.settings.get().revision,
					actionId: "apply",
					scopeRef: h.ledger.scopeRef,
					input: {
						expectedRevision: h.settings.get().revision,
						changes: [],
						structural: [
							{
								structure: "structure:settings.add-connection@2",
								input: {
									connectionId,
									kind: "cloudflare-workers-ai",
									name: "Workers接続",
									accountId,
								},
							},
						],
						...(token ? { keys: [{ connectionId, value: token }] } : {}),
					},
				}),
			});
		const original = h.settings.get().revision;
		const bad = await submit("bad-account", "private-registration-token");
		expect(bad.status).toBe(422);
		expect((await bad.json()).error).toBe("invalid_input");
		const missing = await submit("a".repeat(32));
		expect((await missing.json()).errorCode).toBe("credential_required");
		expect(h.settings.get().revision).toBe(original);
		expect(h.settings.get().connections).toHaveLength(0);
		const valid = await submit("a".repeat(32), "private-registration-token");
		expect(valid.status).toBe(200);
		expect((await valid.json()).status).toBe("accepted");
		expect(h.settings.get().connections).toEqual([
			expect.objectContaining({ id: connectionId, accountId: "a".repeat(32) }),
		]);
		expect(h.settings.credential(h.settings.get().connections[0]!)).toBe(
			"private-registration-token",
		);
		expect(JSON.stringify(h.settings.get())).not.toContain(
			"private-registration-token",
		);
		expect(h.wire).toHaveLength(0);
	} finally {
		await h.close();
	}
});
