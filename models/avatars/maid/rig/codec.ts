import { NodeIO } from "@gltf-transform/core";
import {
	ALL_EXTENSIONS,
	EXTMeshoptCompression,
} from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import assert from "node:assert/strict";
import { join } from "node:path";
const { J, OLD, SRC } = process.env;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({
		"meshopt.decoder": MeshoptDecoder,
		"meshopt.encoder": MeshoptEncoder,
	});
const toJSON = (b) =>
	JSON.parse(
		Buffer.from(
			b.subarray(20, 20 + Buffer.from(b).readUInt32LE(12)),
		).toString(),
	);
if (!process.argv[2]) {
	for (const [label, path] of Object.entries({ OLD, SRC })) {
		const doc = await io.read(path);
		for (const ext of doc.getRoot().listExtensionsUsed())
			if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
		const bytes = await io.writeBinary(doc);
		const [a, b] = [toJSON(await Bun.file(path).bytes()), toJSON(bytes)];
		assert.deepEqual(
			a.nodes.map((n) => n.name),
			b.nodes.map((n) => n.name),
		);
		await Bun.write(join(J, label + ".glb"), bytes);
		console.log(
			label,
			bytes.length,
			b.extensionsRequired,
			b.animations.length,
			b.nodes.length,
		);
	}
} else {
	const [inp, dst] = process.argv.slice(2);
	const doc = await io.read(inp);
	doc
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({
			method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
		});
	const b = await io.writeBinary(doc);
	const src = toJSON(await Bun.file(inp).bytes()),
		decoded = toJSON(b);
	assert.deepEqual(
		src.nodes.map((n) => n.name),
		decoded.nodes.map((n) => n.name),
	);
	assert.deepEqual(src.extras, decoded.extras);
	const roundtrip = await io.readBinary(b);
	const acc = roundtrip.getRoot().listAccessors();
	assert.equal(acc.length, doc.getRoot().listAccessors().length);
	function data(doc) {
		const d = new Map();
		for (const [i, m] of doc.getRoot().listMeshes().entries())
			for (const [j, p] of m.listPrimitives().entries()) {
				const id = i + "-" + m.getName() + "-" + j;
				for (const k of p.listSemantics())
					d.set(id + "-" + k, p.getAttribute(k));
				d.set(id + "-indices", p.getIndices());
				for (const [r, t] of p.listTargets().entries())
					for (const k of t.listSemantics())
						d.set(id + "-target-" + r + "-" + k, t.getAttribute(k));
			}
		for (const a of doc.getRoot().listAnimations())
			for (const c of a.listChannels()) {
				const id =
					a.getName() +
					"/" +
					c.getTargetNode().getName() +
					"/" +
					c.getTargetPath();
				d.set(id + "-times", c.getSampler().getInput());
				d.set(id + "-values", c.getSampler().getOutput());
			}
		for (const s of doc.getRoot().listSkins())
			d.set("skin-" + s.getName(), s.getInverseBindMatrices());
		return d;
	}
	const fields = data(doc),
		restored = data(roundtrip);
	assert.equal(fields.size, restored.size);
	for (const [id, a] of fields) {
		const x = a.getArray(),
			y = restored.get(id).getArray();
		if (!id.endsWith("-indices")) assert.deepEqual(x, y, id);
		else {
			assert.equal(x.length, y.length);
			for (let j = 0; j < x.length; j += 3) {
				const off = x[j] === y[j] ? 0 : x[j] === y[j + 1] ? 1 : 2;
				for (let k = 0; k < 3; k++)
					assert.equal(x[j + k], y[j + ((k + off) % 3)]);
			}
		}
	}
	await Bun.write(dst, b);
	console.log(dst, b.length, "verified accessors", acc.length);
}
