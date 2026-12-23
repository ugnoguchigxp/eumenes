/** Any BMP the system reads, as PNG: the image library behind the other conversions has no BMP reader. */
export function bmpToPng(bytes: Uint8Array, maxPixels: number) {
	return new Bun.Image(bytes, { maxPixels }).png().bytes();
}

/** A 24-bit BMP, bottom row first, from the interleaved pixels of an opaque sRGB image. */
export function encodeBmp(
	pixels: Uint8Array,
	width: number,
	height: number,
	channels = 3,
): Buffer {
	const header = 54;
	const stride = Math.ceil((width * 3) / 4) * 4;
	const bmp = Buffer.alloc(header + stride * height);
	bmp.write("BM", 0, "latin1");
	bmp.writeUInt32LE(bmp.length, 2);
	bmp.writeUInt32LE(header, 10);
	bmp.writeUInt32LE(40, 14);
	bmp.writeInt32LE(width, 18);
	bmp.writeInt32LE(height, 22);
	bmp.writeUInt16LE(1, 26);
	bmp.writeUInt16LE(24, 28);
	bmp.writeUInt32LE(stride * height, 34);
	for (let y = 0; y < height; y++) {
		let to = header + stride * (height - 1 - y);
		let from = y * width * channels;
		for (let x = 0; x < width; x++, from += channels) {
			bmp[to++] = pixels[from + 2]!;
			bmp[to++] = pixels[from + 1]!;
			bmp[to++] = pixels[from]!;
		}
	}
	return bmp;
}
