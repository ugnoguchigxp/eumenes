import type { GLTF } from "@gltf-transform/core";

function jsonEnd(bytes: Buffer) {
	if (
		bytes.length < 20 ||
		bytes.readUInt32LE(0) !== 0x46546c67 ||
		bytes.readUInt32LE(4) !== 2 ||
		bytes.readUInt32LE(8) !== bytes.length ||
		bytes.readUInt32LE(16) !== 0x4e4f534a
	)
		throw Error("GLB 2.0 を指定してください。");
	const end = 20 + bytes.readUInt32LE(12);
	if (end > bytes.length) throw Error("GLB の JSON チャンクが不正です。");
	return end;
}

export function readJson(bytes: Buffer): GLTF.IGLTF {
	return JSON.parse(bytes.toString("utf8", 20, jsonEnd(bytes)));
}

export function replaceJson(bytes: Buffer, json: GLTF.IGLTF) {
	const rest = bytes.subarray(jsonEnd(bytes));
	const body = Buffer.from(JSON.stringify(json));
	const pad = Buffer.alloc(-body.length & 3, 32);
	const header = Buffer.from(bytes.subarray(0, 20));
	header.writeUInt32LE(
		header.length + body.length + pad.length + rest.length,
		8,
	);
	header.writeUInt32LE(body.length + pad.length, 12);
	return Buffer.concat([header, body, pad, rest]);
}
