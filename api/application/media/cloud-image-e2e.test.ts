import { expect, test } from "bun:test";
import type { CloudImagePort } from "../../domains/image";
import {
	ask,
	assignmentAgenda,
	card,
	ended,
	plannedBy,
	reported,
	resources,
	until,
} from "./assignment.fixture";
import { imageFixture, imageQuestion, png } from "./image.fixture";

const speedModel = "fixture-image-fast";
const detailModel = "fixture-image-detail";
const connectionId = crypto.randomUUID();
const bytes = png(24, 16);

function cloudFixture() {
	const modelIds: string[] = [];
	const cloud: CloudImagePort = {
		resolve(model = speedModel) {
			return model === speedModel || model === detailModel
				? { model, connectionId, epoch: 1 }
				: null;
		},
		current: () => true,
		async generate({ choice }) {
			modelIds.push(choice.model);
			return { bytes, width: 24, height: 16, mime: "image/png" };
		},
	};
	return { cloud, modelIds };
}

test("the registered image assignment uses LARM online, the saved default offline, and LARM after recovery", async () => {
	let online = true;
	const larm = imageFixture();
	const { cloud, modelIds } = cloudFixture();
	const gateway = () => {
		const base = larm.gateway();
		return online
			? base
			: {
					...base,
					catalog: async () => {
						throw new TypeError("fixture offline");
					},
				};
	};
	const a = await assignmentAgenda({
		media: larm,
		harness: {
			imageGateway: gateway,
			cloudImage: cloud,
			model: plannedBy({ image: larm }),
		},
	});
	try {
		await a.start();
		expect(card(a, "image.create").revisionId).toBe("toolchain:image.create@5");
		expect(
			a.h.store.read((db) =>
				a.h.routing.cardInTransaction(db, "toolchain:image.create@5"),
			)?.commandInputs,
		).toBeUndefined();
		expect(
			a.h.store.read((db) => a.h.routing.workIntakeFeaturesInTransaction?.(db)),
		).toContainEqual(expect.objectContaining({ id: "image.create" }));
		await ask(a, "image.create", imageQuestion);
		await until(a, () => ended(a));
		const posts = () =>
			larm.requests.filter(
				({ method, path }) =>
					method === "POST" && path === "/v1/images/generations",
			);
		expect(posts()).toHaveLength(1);
		expect(modelIds).toEqual([]);
		online = false;
		await ask(a, "image.create", imageQuestion);
		await reported(a, 2);
		const image = a.h.image!.list("ao")[0]!;
		expect(image).toMatchObject({
			state: "completed",
			provider: "openai",
			actualModel: speedModel,
			width: 24,
			height: 16,
		});
		expect(modelIds).toEqual([speedModel]);
		expect(posts()).toHaveLength(1);
		const path = `/api/images/${image.artifactId}/content`;
		expect((await a.h.app.request(path)).status).toBe(401);
		for (let i = 0; i < 2; i++) {
			const content = await a.h.request(path);
			expect(content.status).toBe(200);
			expect(content.headers.get("content-type")).toBe("image/png");
			expect(new Uint8Array(await content.arrayBuffer())).toEqual(bytes);
		}
		expect((await resources(a)).resources).toContainEqual(
			expect.objectContaining({
				kind: "image",
				uri: `eumenes://image/${image.artifactId}`,
			}),
		);
		await a.h.store.write((db) =>
			a.h.image!.purgeCallInTransaction(db, image.id),
		);
		const forgotten = await a.h.request(path);
		expect(forgotten.status).toBe(404);
		expect(await forgotten.json()).toEqual({ error: "image_not_found" });
		expect(
			larm.requests.some(({ path }) => path.includes(image.artifactId!)),
		).toBe(false);
		online = true;
		await ask(a, "image.create", imageQuestion);
		await until(a, () => ended(a, 3));
		expect(posts()).toHaveLength(2);
		expect(modelIds).toEqual([speedModel]);
	} finally {
		await a.close();
	}
}, 30_000);

test("a failed LARM generation stays on LARM even with cloud images configured", async () => {
	const larm = imageFixture("failure");
	const { cloud, modelIds } = cloudFixture();
	const a = await assignmentAgenda({
		media: larm,
		harness: { cloudImage: cloud, model: plannedBy({ image: larm }) },
	});
	try {
		await a.start();
		await ask(a, "image.create", imageQuestion);
		await until(a, () => ended(a));
		expect(a.h.image!.list("ao")[0]).toMatchObject({
			state: "failed",
			provider: "larm",
		});
		expect(
			larm.requests.filter(
				({ method, path }) =>
					method === "POST" && path === "/v1/images/generations",
			),
		).toHaveLength(1);
		expect(modelIds).toEqual([]);
	} finally {
		await a.close();
	}
}, 30_000);
