import type { CapabilityBindingPort, Prepared } from "../../capabilities";
import type { LarmImageGateway, LarmTestTarget } from "../../larm";

const definition = {
	revision: 1,
	generation: 1,
	hash: "fixture",
	title: "画像",
	summary: "画像試験",
	aliases: [],
	tags: [],
	useWhen: [],
	avoidWhen: [],
	dependencies: [],
};
const prepared = {
	package: {
		...definition,
		kind: "package",
		id: "image.create",
		revision: 2,
		revisionId: "package:image.create@2",
		profileRevisionId: "profile:image.fake@1",
		requiredSkillRevisionIds: ["skill:image.fake@1"],
		toolRevisionIds: ["tool:image.fake@1"],
	},
	dependencies: [
		{
			...definition,
			kind: "profile",
			id: "image.fake",
			revisionId: "profile:image.fake@1",
			body: "担当",
		},
		{
			...definition,
			kind: "skill",
			id: "image.fake",
			revisionId: "skill:image.fake@1",
			body: "手順",
		},
		{
			...definition,
			kind: "tool",
			id: "image.fake",
			revisionId: "tool:image.fake@1",
			title: "生成",
			summary: "画像を生成する",
		},
	],
} satisfies Omit<Prepared, "input">;

export function imageCapabilities(
	validate?: () => void,
	conversation = false,
): CapabilityBindingPort {
	const binding = conversation
		? {
				...prepared,
				package: {
					...prepared.package,
					id: "image.plan",
					revision: 1,
					revisionId: "package:image.plan@1",
				},
			}
		: prepared;
	return {
		prepareActiveByIdInTransaction(_db, _owner, revisionId, input) {
			if (revisionId !== binding.package.revisionId)
				throw new Error("fixture_unexpected_image_capability");
			return { ...binding, input };
		},
		validateInTransaction(_db, active) {
			if (active.package.revisionId !== binding.package.revisionId)
				throw new Error("fixture_unexpected_image_binding");
			validate?.();
		},
	};
}

export const imageTarget: LarmTestTarget = {
	id: "t1",
	name: "image",
	model: "fake-model",
	capability: "media.image.generate",
	protocol: "larm.image-generation.v1",
	kind: "image",
	mode: "service",
	endpoint: "/v1/images/generations",
	profile: "fake",
	revision: "1",
	onDemand: false,
	primary: true,
	description: "画像を生成する",
};

const unexpected = () => {
	throw new Error("fixture_unexpected_image_gateway_operation");
};

export function imageGateway(
	execute: LarmImageGateway["execute"],
	overrides?: Pick<Partial<LarmImageGateway>, "artifact" | "images">,
	targets = [imageTarget],
): LarmImageGateway {
	return {
		catalog: async () => ({ targets, errors: [], discoveredAt: Date.now() }),
		execute,
		mediaBinding: "fixture-image",
		images: { list: unexpected, remove: unexpected, get: unexpected },
		imageImports: {
			identity: "fixture-image",
			read: unexpected,
			send: unexpected,
		},
		artifact: unexpected,
		...overrides,
	};
}
