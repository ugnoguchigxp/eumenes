import { NodeIO } from "@gltf-transform/core";
import {
	ALL_EXTENSIONS,
	EXTMeshoptCompression,
} from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = join(import.meta.dir, "..");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({
		"meshopt.decoder": MeshoptDecoder,
		"meshopt.encoder": MeshoptEncoder,
	});
async function unpack() {
	const doc = await io.read(join(dir, "../maid/gait/AI-Maid-san.glb"));
	for (const ext of doc.getRoot().listExtensionsUsed()) {
		if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
	}
	await io.write(join(dir, "work/r56.glb"), doc);
}
async function pack(doc, name) {
	const root = doc.getRoot();
	for (const a of root.listAccessors())
		if (a.listParents().length === 1) a.dispose();
	doc
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	const bytes = await io.writeBinary(doc);
	const restored = (await io.readBinary(bytes)).getRoot();
	assert.deepEqual(
		restored.listNodes().map((n) => n.getName()),
		root.listNodes().map((n) => n.getName()),
	);
	assert.deepEqual(restored.getExtras(), root.getExtras());
	assert.equal(root.listAnimations().length, 10);
	assert.equal(restored.listAnimations().length, 10);
	for (const [i, clip] of root.listAnimations().entries()) {
		const other = restored.listAnimations()[i];
		assert.equal(clip.getName(), other.getName());
		for (const [j, c] of clip.listChannels().entries()) {
			const d = other.listChannels()[j];
			assert.equal(c.getTargetNode()?.getName(), d.getTargetNode()?.getName());
			assert.equal(c.getTargetPath(), d.getTargetPath());
			assert.deepEqual(
				c.getSampler().getOutput().getArray(),
				d.getSampler().getOutput().getArray(),
			);
			assert.deepEqual(
				c.getSampler().getInput().getArray(),
				d.getSampler().getInput().getArray(),
			);
		}
	}
	await Bun.write(join(dir, name + ".glb"), bytes);
	console.log(name, bytes.length, restored.listNodes().length, "nodes");
}
async function make() {
	const pilot = await io.read(join(dir, "work/pilot.glb"));
	const cockpit = await io.read(join(dir, "work/cockpit.glb"));
	await pack(cockpit, "Cockpit");
	await pack(pilot, "AI-Maid-san-Pilot");
}
if (process.argv.includes("--unpack")) await unpack();
else await make();
