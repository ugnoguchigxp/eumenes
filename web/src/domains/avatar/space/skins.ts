import { build } from "../backdrop-gl";
import { skinFragment, skinVertex } from "./shaders";
import {
	WORLD_COUNT,
	worldKinds,
	type StarSystem,
	type World,
} from "./systems";

/** A world's surface is painted in this many strips, one a frame, so no frame waits long for it. */
const SKIN_STRIPS = 8;
/** The painted picture is at least and at most this wide; it is half as high. */
const skinWidths = [256, 2048] as const;
/** An area lower than this has not been laid out yet: nothing is painted for it. */
const lowestArea = 16;
/** Worlds whose pictures were finished in plain view come in over this many frames. */
const fadeFrames = 10;

/**
 * A world's painted ground, and where people live the lights of its towns at night, painted at
 * the same size.
 */
export type Skin = {
	texture: WebGLTexture;
	lamps: WebGLTexture | null;
	width: number;
	height: number;
};

/**
 * The painted surfaces of the worlds of one system: a picture for each, laid round its globe.
 * "corners" is the buffer of the four corners of the whole area.
 */
export function createSkins(gl: WebGLRenderingContext, corners: WebGLBuffer) {
	const painter = build(
		gl,
		skinVertex,
		skinFragment,
		["corner"],
		[
			"kind",
			"paintA",
			"paintB",
			"paintC",
			"paintD",
			"shapeA",
			"shapeB",
			"shapeC",
			"towns",
		],
	);
	const easel = gl.createFramebuffer();
	/** What a slot without a world reads: its shader never looks, but a sampler needs a texture. */
	const blank = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, blank);
	gl.texImage2D(
		gl.TEXTURE_2D,
		0,
		gl.RGBA,
		1,
		1,
		0,
		gl.RGBA,
		gl.UNSIGNED_BYTE,
		new Uint8Array(4),
	);
	let painted: StarSystem | undefined;
	/** The height of the area the pictures were sized for. */
	let sized = 0;
	/** The pictures on show, and those being painted to take their place. */
	let shown: Skin[] = [];
	let fresh: Skin[] | undefined;
	/** The strips still to paint: which world, which strip, and whether of its lights. */
	let waiting: [slot: number, strip: number, lights: boolean][] = [];
	/** How far the worlds have come into view since their pictures were finished: 0 to 1. */
	let fade = 1;
	const discard = (skins: Skin[]) => {
		for (const skin of skins) {
			gl.deleteTexture(skin.texture);
			if (skin.lamps) gl.deleteTexture(skin.lamps);
		}
	};

	/** An empty picture for one world, as fine as the world is large on the screen. */
	function stretch(world: World, height: number): Skin {
		// One step of the picture for each pixel, where the world faces the viewer.
		const wanted = world.radius * height * Math.PI;
		const most = Math.min(skinWidths[1], gl.getParameter(gl.MAX_TEXTURE_SIZE));
		let width = skinWidths[0];
		while (width < wanted && width < most) width *= 2;
		const texture = canvas(width);
		let lamps: WebGLTexture | null = null;
		try {
			if (world.towns) lamps = canvas(width);
		} catch (error) {
			gl.deleteTexture(texture);
			throw error;
		}
		return { texture, lamps, width, height: width / 2 };
	}

	/** One empty picture, twice as wide as it is high, that can be painted into. */
	function canvas(width: number) {
		const texture = gl.createTexture();
		if (!texture) throw new Error("Backdrop unavailable");
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			width,
			width / 2,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		// Round the world the picture meets itself; at the poles it ends.
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.bindFramebuffer(gl.FRAMEBUFFER, easel);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			texture,
			0,
		);
		const paintable =
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		if (!paintable) {
			gl.deleteTexture(texture);
			throw new Error("Backdrop unavailable");
		}
		return texture;
	}

	/** New pictures for this system, every strip of them waiting to be painted. */
	function begin(system: StarSystem, height: number) {
		if (fresh) discard(fresh);
		painted = system;
		sized = height;
		const made: Skin[] = [];
		try {
			for (const world of system.worlds.slice(0, WORLD_COUNT))
				made.push(stretch(world, height));
		} catch (error) {
			// The pictures made before the one that failed are given back too.
			discard(made);
			fresh = undefined;
			throw error;
		}
		fresh = made;
		waiting = fresh.flatMap((skin, slot) =>
			[false, ...(skin.lamps ? [true] : [])].flatMap((lights) =>
				Array.from(
					{ length: SKIN_STRIPS },
					(_, strip): [number, number, boolean] => [slot, strip, lights],
				),
			),
		);
	}

	/** Paints one strip of one world's surface, or of its lights, into its picture. */
	function paint(slot: number, strip: number, lights: boolean) {
		const world = painted!.worlds[slot]!;
		const skin = fresh![slot]!;
		const { shape } = world;
		gl.bindFramebuffer(gl.FRAMEBUFFER, easel);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			lights ? skin.lamps! : skin.texture,
			0,
		);
		const tall = skin.height / SKIN_STRIPS;
		gl.viewport(0, 0, skin.width, skin.height);
		gl.enable(gl.SCISSOR_TEST);
		gl.scissor(0, strip * tall, skin.width, tall);
		gl.disable(gl.BLEND);
		gl.useProgram(painter.program);
		gl.uniform1f(painter.at.kind!, worldKinds.indexOf(world.kind));
		gl.uniform3fv(painter.at.paintA!, world.paint[0]);
		gl.uniform3fv(painter.at.paintB!, world.paint[1]);
		gl.uniform3fv(painter.at.paintC!, world.paint[2]);
		gl.uniform3fv(painter.at.paintD!, world.paint[3]);
		gl.uniform4f(
			painter.at.shapeA!,
			shape.scale,
			shape.warp,
			shape.level,
			shape.rough,
		);
		gl.uniform4f(
			painter.at.shapeB!,
			shape.bands,
			shape.twist,
			shape.storms,
			shape.craters,
		);
		gl.uniform2f(painter.at.shapeC!, shape.caps, world.seed);
		gl.uniform2f(painter.at.towns!, world.towns?.amount ?? 0, lights ? 1 : 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		gl.disable(gl.SCISSOR_TEST);
		gl.enable(gl.BLEND);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}

	return {
		blank,
		/** The picture of the world in this place of the system; none where there is no world, or none yet. */
		of: (slot: number) => shown[slot],
		/** How much of the worlds shows: they come in softly when their pictures were finished in plain view. */
		get fade() {
			return fade;
		},
		/**
		 * Keeps the pictures those of this system, painting a strip or two a frame so that no frame
		 * waits long. The tunnel hides the sky while a new system's are painted; where the worlds
		 * are to show before their pictures are finished (the first system) they come in once they
		 * are. With `hurry` everything is painted at once: a still picture has no later frame.
		 * It leaves the viewport for the caller to set again.
		 */
		follow(
			system: StarSystem,
			height: number,
			showing: boolean,
			hurry: boolean,
		) {
			gl.activeTexture(gl.TEXTURE0);
			if (height < lowestArea) return;
			// The same system may come as a new object, its worlds placed for another shape of the
			// area: their surfaces are the same, and the pictures stay.
			if (
				system.index !== painted?.index ||
				system.worlds.length !== painted.worlds.length
			) {
				discard(shown);
				shown = [];
				fade = 1;
				begin(system, height);
			}
			// An area that has grown much since shows the pictures too coarse: finer ones are
			// painted while the old stay on show.
			else if (!fresh && height > sized * 1.5) begin(system, height);
			painted = system;
			fade = Math.min(1, fade + 1 / fadeFrames);
			if (!fresh) return;
			for (
				let strips = hurry ? waiting.length : showing ? 2 : 1;
				strips > 0 && waiting.length;
				strips--
			)
				paint(...waiting.shift()!);
			if (waiting.length) return;
			if (showing && !hurry && !shown.length) fade = 0;
			discard(shown);
			shown = fresh;
			fresh = undefined;
		},
	};
}
