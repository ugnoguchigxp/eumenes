/**
 * Has numbers sent up as they lie. Beside three.js, which turns pictures upside down as each one
 * asks and leaves it at that, the last one's wish would hold for these too.
 */
export function asTheyLie(gl: WebGL2RenderingContext) {
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
}

/**
 * Square pictures of four half floats a cell, one layer each, with their smaller levels, on the
 * graphics card. Made when the first comes; the texture unit 0 is used for sending them up.
 */
export function createPictureStack(
	gl: WebGL2RenderingContext,
	{
		side,
		layers,
		wrap,
		anisotropy,
	}: {
		/** Cells a side, a power of two. */
		side: number;
		layers: number;
		/** gl.REPEAT or gl.CLAMP_TO_EDGE. */
		wrap: number;
		anisotropy: EXT_texture_filter_anisotropic | null;
	},
) {
	const target = gl.TEXTURE_2D_ARRAY;
	let texture: WebGLTexture | undefined;
	return {
		get texture() {
			return texture;
		},
		/** Sends one picture up, its levels from the largest down to one cell. */
		put(layer: number, levels: readonly Uint16Array[]) {
			gl.activeTexture(gl.TEXTURE0);
			if (!texture) {
				texture = gl.createTexture();
				gl.bindTexture(target, texture);
				gl.texStorage3D(
					target,
					Math.log2(side) + 1,
					gl.RGBA16F,
					side,
					side,
					layers,
				);
				for (const [name, value] of [
					[gl.TEXTURE_WRAP_S, wrap],
					[gl.TEXTURE_WRAP_T, wrap],
					[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
					[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
				] as const)
					gl.texParameteri(target, name, value);
				if (anisotropy)
					gl.texParameterf(target, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
			}
			gl.bindTexture(target, texture);
			asTheyLie(gl);
			levels.forEach((level, i) =>
				gl.texSubImage3D(
					target,
					i,
					0,
					0,
					layer,
					side >> i,
					side >> i,
					1,
					gl.RGBA,
					gl.HALF_FLOAT,
					level,
				),
			);
		},
		dispose() {
			if (texture) gl.deleteTexture(texture);
		},
	};
}
