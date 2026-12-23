import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

await MeshoptDecoder.ready;
const source = Bun.argv[2];
const destination = Bun.argv[3];
const data = Buffer.from(await Bun.file(source).arrayBuffer());
const json = JSON.parse(
	data.subarray(20, 20 + data.readUInt32LE(12)).toString(),
);
const document = await new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ "meshopt.decoder": MeshoptDecoder })
	.readBinary(data);
const root = document.getRoot();
const nodes = root.listNodes();
const bones = root.listSkins()[0].listJoints();
const profile = json.extras.formaControls;
const faceControls = profile.inputs.filter((input: any) =>
	/^Param(Eye|Brow|Mouth|Cheek)/.test(input.id),
);
const faceNodes = new Set(
	faceControls.flatMap((control: any) =>
		control.targets.map((target: any) => nodes[target.node]),
	),
);
const tracks = root.listAnimations().map((animation) => {
	const channels = animation.listChannels().flatMap((channel) => {
		const node = channel.getTargetNode()!;
		if (!bones.includes(node) && !faceNodes.has(node)) return [];
		const sampler = channel.getSampler()!;
		return [
			{
				name: node.getName(),
				path: channel.getTargetPath(),
				interpolation: sampler.getInterpolation(),
				times: Array.from(sampler.getInput()!.getArray()!),
				values: Array.from(sampler.getOutput()!.getArray()!),
			},
		];
	});
	return { name: animation.getName(), channels };
});
const rig = Object.fromEntries(
	bones.map((b) => [
		b.getName(),
		{
			parent: b.getParentNode()?.getName(),
			local: b.getRotation(),
			world: b.getWorldRotation(),
			point: b.getWorldTranslation(),
		},
	]),
);
const facial = Object.fromEntries(
	faceControls.map((input: any) => [input.id, input.targets[0]]),
);
await Bun.write(
	destination,
	JSON.stringify({ rig, tracks, motions: profile.motions, facial }),
);
console.log(
	bones.length,
	"joints",
	tracks.length,
	"clips",
	faceControls.length,
	"facial controls",
);
