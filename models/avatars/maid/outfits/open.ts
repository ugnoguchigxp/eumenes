// 圧縮した GLB を、numpy で読める形に開く。bun open.ts IN.glb OUT.glb
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error("bun open.ts IN.glb OUT.glb");
await MeshoptDecoder.ready;
const io = new NodeIO()
	.registerExtensions(ALL_EXTENSIONS)
	.registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(input);
for (const extension of doc.getRoot().listExtensionsUsed())
	if (extension.extensionName === "EXT_meshopt_compression")
		extension.dispose();
await doc.transform(dequantize());
await io.write(output, doc);
