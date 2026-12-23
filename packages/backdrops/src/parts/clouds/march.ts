import { build, type Program } from "../backdrop-gl";
import {
	COVER_SIZE,
	DETAIL_SIZE,
	SHAPE,
	SHAPE_SIZE,
	cloudMarchFragment,
	cloudOffsets,
	coverFragment,
	detailFragment,
	fullVertex,
	shapeFragment,
	type CloudLayer,
} from "./volume";

/** What a program holding cloudGlsl asks for; `set` gives it. */
export const cloudUniforms = [
	"uCover",
	"uNoise",
	"uDetail",
	"uLayerShape",
	"uCoverOff",
	"uShapeOff",
	"uDetailOff",
	"uCirrusOff",
	"uLayer",
	"uLayerLook",
	"uCirrus",
] as const;

/** Which clouds, and where: the scene's origin in absolute metres (x, z), and how far they have drifted. */
export type CloudPlace = {
	layer: CloudLayer;
	origin: readonly [number, number];
	drift: readonly [number, number];
};

export type CloudView = CloudPlace & {
	/** From a point of the picture (−1 to 1, then 1, 1) to its ray, column by column; the eye, from the origin. */
	ray: Float32Array;
	eye: readonly [number, number, number];
	/** Metres one sees through the haze. */
	visibility: number;
	/** One picture that stays: the steps begin at the same place every time. */
	still?: boolean;
	/** The scene the clouds stand in, its distance in alpha; none when they are behind everything. */
	scene?: WebGLTexture | null;
	/** Gives the program its light: the uniforms `air` declares. */
	light: (at: Program["at"]) => void;
};

export type CloudOptions = {
	/** The light the clouds stand in, as GLSL (see cloudMarchFragment), and its uniforms. */
	air: string;
	airUniforms: readonly string[];
	/** The clouds are behind everything, not standing in a scene. */
	open?: boolean;
	/** At most this many texels are marched; a third of the picture along each side otherwise. */
	most?: number;
};

/**
 * The clouds on the graphics card, for any WebGL2 context: their noises, made once, and the march
 * through them into a small picture of its own (`texture`: the clouds' light, and in alpha the
 * share of what is behind them that shows), which the scene softens and lays over its sky.
 * It leaves its own program, target and texture units 0, 1, 2 and 8 bound.
 */
export function createClouds(
	gl: WebGL2RenderingContext,
	options: CloudOptions,
) {
	const { air, airUniforms, open = false, most = Infinity } = options;
	if (!gl.getExtension("EXT_color_buffer_float"))
		throw new Error("Clouds unavailable: no float pictures");
	const march = build(
		gl,
		fullVertex,
		cloudMarchFragment(air, open),
		[],
		[
			"uScene",
			"uSkyRay",
			"uCam",
			"uVisibility",
			"uTurn",
			...airUniforms,
			...cloudUniforms,
		],
	);
	const empty = gl.createVertexArray();
	const noises = makeNoises(gl, empty);
	const texture = gl.createTexture();
	const frame = gl.createFramebuffer();
	let width = 0;
	let height = 0;
	/** Each picture starts the clouds' steps at a different place, so their grain moves and the eye averages it out. */
	let turn = 0;

	/** Gives `at`'s program the noises (units 1, 2 and 8) and the layer's numbers. */
	function set(at: Program["at"], { layer, origin, drift }: CloudPlace) {
		if (!at.uLayer && !at.uCirrus) return;
		const off = cloudOffsets(origin, drift);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, noises.cover);
		gl.uniform1i(at.uCover!, 1);
		gl.activeTexture(gl.TEXTURE2);
		gl.bindTexture(gl.TEXTURE_3D, noises.shape);
		gl.uniform1i(at.uNoise!, 2);
		if (at.uDetail) {
			gl.activeTexture(gl.TEXTURE8);
			gl.bindTexture(gl.TEXTURE_3D, noises.detail);
			gl.uniform1i(at.uDetail, 8);
		}
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform2fv(at.uCoverOff!, off.cover);
		gl.uniform2fv(at.uShapeOff!, off.shape);
		gl.uniform2fv(at.uDetailOff!, off.detail);
		gl.uniform4fv(at.uCirrusOff!, off.cirrus);
		gl.uniform4f(at.uLayer!, layer.base, layer.top, layer.towers, layer.cover);
		gl.uniform2f(at.uLayerLook!, layer.density, layer.deck);
		gl.uniform2f(at.uLayerShape!, SHAPE / layer.billow, layer.wear);
		gl.uniform1f(at.uCirrus!, layer.cirrus);
	}

	return {
		/** The clouds last drawn. */
		texture,
		/** Their noises, for whatever else hangs in the air. */
		noises,
		set,
		/** For a picture of `w` × `h`: a third of it along each side (they are soft; it is a costly pass). */
		resize(w: number, h: number) {
			const share = Math.max(3, Math.sqrt((w * h) / most));
			const nextWidth = Math.max(1, Math.ceil(w / share));
			const nextHeight = Math.max(1, Math.ceil(h / share));
			if (nextWidth === width && nextHeight === height) return;
			width = nextWidth;
			height = nextHeight;
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA16F,
				width,
				height,
				0,
				gl.RGBA,
				gl.HALF_FLOAT,
				null,
			);
			for (const [name, value] of [
				[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
				[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
				[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
				[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
			] as const)
				gl.texParameteri(gl.TEXTURE_2D, name, value);
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.framebufferTexture2D(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.TEXTURE_2D,
				texture,
				0,
			);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		},
		/** Marches through the clouds seen in `view`, into `texture`. */
		draw(view: CloudView) {
			for (const test of [
				gl.DEPTH_TEST,
				gl.STENCIL_TEST,
				gl.SCISSOR_TEST,
				gl.CULL_FACE,
				gl.BLEND,
			])
				gl.disable(test);
			gl.colorMask(true, true, true, true);
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.viewport(0, 0, width, height);
			gl.bindVertexArray(empty);
			gl.useProgram(march.program);
			view.light(march.at);
			set(march.at, view);
			if (!open) {
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, view.scene ?? null);
				gl.uniform1i(march.at.uScene!, 0);
			}
			gl.uniformMatrix4fv(march.at.uSkyRay!, false, view.ray);
			gl.uniform3fv(march.at.uCam!, view.eye);
			gl.uniform1f(march.at.uVisibility!, view.visibility);
			turn = view.still ? 0 : (turn + 0.618034) % 1;
			gl.uniform1f(march.at.uTurn!, turn);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		},
		dispose() {
			gl.deleteProgram(march.program);
			gl.deleteVertexArray(empty);
			gl.deleteTexture(noises.cover);
			gl.deleteTexture(noises.shape);
			gl.deleteTexture(noises.detail);
			gl.deleteTexture(texture);
			gl.deleteFramebuffer(frame);
		},
	};
}
export type Clouds = ReturnType<typeof createClouds>;

/** The clouds' noises: the shape and the detail, both 3D, and the weather map. */
function makeNoises(
	gl: WebGL2RenderingContext,
	empty: WebGLVertexArrayObject | null,
) {
	const textureOf = (target: GLenum, size: number) => {
		const texture = gl.createTexture();
		gl.bindTexture(target, texture);
		const levels = Math.log2(size) + 1;
		if (target === gl.TEXTURE_3D)
			gl.texStorage3D(target, levels, gl.RGBA8, size, size, size);
		else gl.texStorage2D(target, levels, gl.RGBA8, size, size);
		for (const wrap of [
			gl.TEXTURE_WRAP_S,
			gl.TEXTURE_WRAP_T,
			gl.TEXTURE_WRAP_R,
		])
			gl.texParameteri(target, wrap, gl.REPEAT);
		gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		return texture;
	};
	gl.activeTexture(gl.TEXTURE0);
	const shape = textureOf(gl.TEXTURE_3D, SHAPE_SIZE);
	const detail = textureOf(gl.TEXTURE_3D, DETAIL_SIZE);
	const cover = textureOf(gl.TEXTURE_2D, COVER_SIZE);
	const maker = gl.createFramebuffer();
	gl.bindFramebuffer(gl.FRAMEBUFFER, maker);
	gl.bindVertexArray(empty);
	for (const [fragment, texture, size] of [
		[shapeFragment, shape, SHAPE_SIZE],
		[detailFragment, detail, DETAIL_SIZE],
	] as const) {
		const slices = build(gl, fullVertex, fragment, [], ["uSlice"]);
		gl.useProgram(slices.program);
		gl.viewport(0, 0, size, size);
		for (let z = 0; z < size; z++) {
			gl.framebufferTextureLayer(
				gl.FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				texture,
				0,
				z,
			);
			gl.uniform1f(slices.at.uSlice!, z);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}
		gl.bindTexture(gl.TEXTURE_3D, texture);
		gl.generateMipmap(gl.TEXTURE_3D);
		gl.deleteProgram(slices.program);
	}
	const map = build(gl, fullVertex, coverFragment, [], []);
	gl.useProgram(map.program);
	gl.framebufferTexture2D(
		gl.FRAMEBUFFER,
		gl.COLOR_ATTACHMENT0,
		gl.TEXTURE_2D,
		cover,
		0,
	);
	gl.viewport(0, 0, COVER_SIZE, COVER_SIZE);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	gl.bindTexture(gl.TEXTURE_2D, cover);
	gl.generateMipmap(gl.TEXTURE_2D);
	gl.deleteProgram(map.program);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.deleteFramebuffer(maker);
	return { shape, detail, cover };
}
