import type {
	CapabilityBindingPort,
	FixedDefinition,
} from "../../capabilities";
import type { LarmMusicGateway, LarmTestTarget } from "../../larm";

const definition = {
	revision: 1,
	generation: 1,
	hash: "fixture",
	title: "音楽",
	summary: "音楽試験",
	aliases: [],
	tags: [],
	useWhen: [],
	avoidWhen: [],
	dependencies: [],
};
const musicPackage: FixedDefinition = {
	...definition,
	kind: "package",
	id: "music.create",
	revision: 3,
	revisionId: "package:music.create@3",
	profileRevisionId: "profile:music.fake@1",
	requiredSkillRevisionIds: ["skill:music.fake@1"],
};
const playbackPackage: FixedDefinition = {
	...musicPackage,
	id: "music.playback",
	revision: 2,
	revisionId: "package:music.playback@2",
};
const guidance: FixedDefinition[] = [
	{
		...definition,
		kind: "profile",
		id: "music.fake",
		revisionId: "profile:music.fake@1",
		body: "担当",
	},
	{
		...definition,
		kind: "skill",
		id: "music.fake",
		revisionId: "skill:music.fake@1",
		body: "手順",
	},
];
const playbackTool: FixedDefinition = {
	...definition,
	kind: "tool",
	id: "music.library",
	revision: 2,
	revisionId: "tool:music.library@2",
	schemaKey: "musicPlaybackPlanV2",
};

export function musicCapabilities(
	options: { validate?: () => void; v2?: boolean } = {},
): CapabilityBindingPort {
	return {
		prepareActiveByIdInTransaction(_db, _owner, revisionId, input) {
			if (revisionId === musicPackage.revisionId)
				return { package: musicPackage, dependencies: guidance, input };
			if (revisionId === playbackPackage.revisionId)
				return {
					package: playbackPackage,
					dependencies: options.v2 ? [...guidance, playbackTool] : guidance,
					input,
				};
			throw new Error("fixture_unexpected_music_capability");
		},
		validateInTransaction(_db, binding) {
			if (
				binding.package.revisionId !== musicPackage.revisionId &&
				binding.package.revisionId !== playbackPackage.revisionId
			)
				throw new Error("fixture_unexpected_music_binding");
			options.validate?.();
		},
	};
}

const musicTarget: LarmTestTarget = {
	id: "media.music.generate",
	name: "media.music.generate",
	model: "fake-model",
	capability: "media.music.generate",
	protocol: "fake.v1",
	kind: "music",
	mode: "service",
	endpoint: "/v1/music/generations",
	profile: "fake",
	revision: "1",
	onDemand: false,
	primary: true,
	description: "fake service",
};
export const artworkTarget: LarmTestTarget = {
	...musicTarget,
	id: "media.image.generate",
	name: "media.image.generate",
	capability: "media.image.generate",
	protocol: "larm.image-generation.v1",
	kind: "image",
	endpoint: "/v1/images/generations",
};

export const unexpectedGatewayCall = () => {
	throw new Error("fixture_unexpected_music_gateway_operation");
};

export function musicGateway(options: {
	execute: LarmMusicGateway["execute"];
	targets?: LarmTestTarget[];
	images?: LarmMusicGateway["images"];
	library?: Partial<LarmMusicGateway["library"]>;
}): LarmMusicGateway {
	return {
		musicProviders: async () => ({ providers: [] }),
		catalog: async () => ({
			targets: options.targets ?? [musicTarget, artworkTarget],
			errors: [],
			discoveredAt: Date.now(),
		}),
		execute: options.execute,
		images: options.images ?? { remove: unexpectedGatewayCall },
		library: {
			tags: unexpectedGatewayCall,
			tracks: unexpectedGatewayCall,
			detail: unexpectedGatewayCall,
			favorite: unexpectedGatewayCall,
			remove: unexpectedGatewayCall,
			audio: unexpectedGatewayCall,
			...options.library,
		},
	};
}

type LibraryTrack = Awaited<ReturnType<LarmMusicGateway["library"]["detail"]>>;
export function musicLibraryTrack(
	id: string,
	fields?: Partial<Omit<LibraryTrack, "id">>,
): LibraryTrack {
	return {
		id,
		title: id,
		tags: ["calm", "piano"],
		prompt: "soft piano",
		instrumental: true,
		model: "fake-model",
		format: "mp3",
		durationSeconds: 30.4,
		createdAt: "2026-11-01T00:00:00.000Z",
		favorite: false,
		audioUrl: `/v1/music/tracks/${id}/audio`,
		metadataUrl: `/v1/music/tracks/${id}/metadata`,
		...fields,
	};
}
