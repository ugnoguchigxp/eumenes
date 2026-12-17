import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { workersSettingsFixture } from "./workers-ai-settings.fixture";

test("Display v14 upgrades published versions immutably and reimports idempotently", async () => {
	const h = await workersSettingsFixture();
	try {
		const bundle = JSON.parse(
			readFileSync(
				new URL(
					"../../domains/capabilities/bundles/settings.spatial.bundle.json",
					import.meta.url,
				),
				"utf8",
			),
		);
		const legacy = { ...bundle, artifacts: bundle.artifacts.slice(0, -1) };
		const imported = await h.store.write((db) =>
			h.caps.importBundleInTransaction(db, legacy, h.host()),
		);
		expect(imported.issues).toEqual([]);
		const previousIds = [6, 7, 8, 9, 10, 11, 12, 13].map(
			(revision) => `artifact:settings.display@${revision}`,
		);
		const previous = () =>
			h.store.read((db) =>
				previousIds.map((id) => h.caps.documentInTransaction(db, id)),
			);
		const before = previous();
		expect(before.every(Boolean)).toBe(true);
		for (let i = 0; i < 2; i++) {
			const result = await h.store.write((db) =>
				h.caps.importBundleInTransaction(db, bundle, h.host()),
			);
			expect(result.issues).toEqual([]);
		}
		expect(previous()).toEqual(before);
		const active = h.store
			.read((db) => h.caps.artifactsInTransaction(db))
			.filter((a) => a.artifactId === "settings.display");
		expect(active.map((a) => a.artifactRevisionId)).toEqual([
			"artifact:settings.display@14",
		]);
		const latest = bundle.artifacts.at(-1);
		const background = latest.fields.find(
			(f: { fieldId: string }) => f.fieldId === "appearance.background",
		);
		expect(background.defaultValue).toBe("live2d-hiyori");
		expect(background.options.map((o: { value: string }) => o.value)).toEqual([
			"live2d-hiyori",
			"glb-midnight",
			"glb-maid",
			"spatial",
		]);
		const layout = latest.variants[0].definition;
		expect(layout.direction).toBe("form-preview");
		expect(
			layout.children.map((child: { view: string }) => child.view),
		).toEqual(["settings-section", "subtitle-preview"]);
		expect(
			latest.fields.find(
				(f: { fieldId: string }) =>
					f.fieldId === "appearance.avatar-background-color",
			),
		).toMatchObject({
			path: "$.general.avatarBackgroundColor",
			control: "color",
			unset: "delete-key",
			visibleWhen: "condition:settings.background-avatar@1",
		});
		const scatter = latest.fields.find(
			(f: { fieldId: string }) => f.fieldId === "spatial.scatter",
		);
		expect(scatter.max).toBe(500);
		expect(scatter.defaultValue).toBe("350");
		expect(
			latest.fields.some(
				(f: { fieldId: string }) => f.fieldId === "spatial.spin-speed",
			),
		).toBe(false);
	} finally {
		await h.close();
	}
});

test("Display saves different Live2D colours through the published settings action and resets to the default", async () => {
	const h = await workersSettingsFixture();
	try {
		const bundle = JSON.parse(
			readFileSync(
				new URL(
					"../../domains/capabilities/bundles/settings.spatial.bundle.json",
					import.meta.url,
				),
				"utf8",
			),
		);
		const imported = await h.store.write((db) =>
			h.caps.importBundleInTransaction(db, bundle, h.host()),
		);
		expect(imported.issues).toEqual([]);

		const headers = {
			authorization: "Bearer fixture-workers-api-browser-token",
			"content-type": "application/json",
		};
		const list = await h.app.request("/api/toolchain-artifacts", { headers });
		const active = (
			(await list.json()) as {
				artifacts: { artifactId: string; artifactRevisionId: string }[];
			}
		).artifacts.find(({ artifactId }) => artifactId === "settings.display");
		expect(active).toBeDefined();
		const artifactRevisionId = active!.artifactRevisionId;
		const ref = encodeURIComponent(artifactRevisionId);
		const artifact = await h.app.request("/api/toolchain-artifacts/" + ref, {
			headers,
		});
		const { scopeRef } = (await artifact.json()) as { scopeRef: string };
		const source = "settings-display";
		const get = async () => {
			const response = await h.app.request("/api/settings", { headers });
			expect(response.status).toBe(200);
			return (await response.json()) as ReturnType<typeof h.settings.get>;
		};
		async function save(changes: object[]) {
			const { revision } = await get();
			const now = Date.now();
			const response = await h.app.request("/api/toolchain-actions", {
				method: "POST",
				headers,
				body: JSON.stringify({
					version: 1,
					eventId: crypto.randomUUID(),
					eventCreatedAt: new Date(now).toISOString(),
					eventExpiresAt: new Date(now + 60_000).toISOString(),
					artifactId: "tab-display",
					artifactRevisionId,
					scopeRef,
					source,
					sourceRevision: revision,
					actionId: "apply",
					input: { expectedRevision: revision, changes },
				}),
			});
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({ status: "accepted" });
			return (await get()).general;
		}
		const fieldId = "appearance.avatar-background-color";
		const backgroundFieldId = "appearance.background";
		expect((await get()).general.background).toBe("live2d-hiyori");
		for (const value of ["glb-midnight", "glb-maid"] as const) {
			expect(
				(await save([{ fieldId: backgroundFieldId, value }])).background,
			).toBe(value);
		}
		expect(
			(await save([{ fieldId: backgroundFieldId, value: "spatial" }]))
				.background,
		).toBe("spatial");
		expect(
			(await save([{ fieldId: backgroundFieldId, unset: true }])).background,
		).toBe("live2d-hiyori");
		expect(await save([{ fieldId, value: "#e46a90" }])).toMatchObject({
			background: "live2d-hiyori",
			avatarBackgroundColor: "#e46a90",
		});
		expect(
			(await save([{ fieldId, value: "#36a8c7" }])).avatarBackgroundColor,
		).toBe("#36a8c7");
		expect(await save([{ fieldId, unset: true }])).not.toHaveProperty(
			"avatarBackgroundColor",
		);
	} finally {
		await h.close();
	}
});
