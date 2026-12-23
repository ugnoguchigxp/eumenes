import { duneUniforms } from "../../parts/dunes";
import { rangeUniforms } from "../../parts/mountains";
import { TILE } from "../../parts/noise";
import { lavaUniforms } from "../../parts/volcano";
import type { FlightPose } from "./course";
import type { FlightCountry } from "./environment";
import type { Programs } from "./programs";
import { MAP_SIZE, MAP_SPAN } from "./shaders";
import type { Standing } from "./standing";

const mapUniforms = [
	"uMapStart",
	"uMapFrom",
	"uNoiseTile",
	"uOases",
	...rangeUniforms,
	...duneUniforms,
	...lavaUniforms,
] as const;

/** Where the map lies: its middle, metres in the tile, and how far the tile's start is into it. */
export type MapPlace = {
	centre: readonly [number, number];
	shift: readonly [number, number];
};

const wrap = (n: number, m: number) => ((n % m) + m) % m;

/** The height map the shadows are found in, drawn round the eye each frame. */
export function createHeightMap(
	gl: WebGL2RenderingContext,
	{
		programs,
		standing,
		empty,
	}: {
		programs: Programs;
		standing: Standing;
		empty: WebGLVertexArrayObject | null;
	},
) {
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, MAP_SIZE, MAP_SIZE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
	const frame = gl.createFramebuffer();
	/**
	 * What the height map holds: the country, and the texel (counted in the world, not the tile)
	 * the eye was over. Only the strips the eye has come within reach of since are drawn.
	 */
	let drawn: { land: FlightCountry; at: [number, number] } | undefined;
	gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
	gl.framebufferTexture2D(
		gl.FRAMEBUFFER,
		gl.COLOR_ATTACHMENT0,
		gl.TEXTURE_2D,
		texture,
		0,
	);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);

	/** The texels (counted in the world) newly in reach along one axis, drawn where they wrap to: one or two strips. */
	function strip(axis: 0 | 1, from: number, count: number) {
		let first = wrap(from, MAP_SIZE);
		let left = count;
		while (left > 0) {
			const n = Math.min(left, MAP_SIZE - first);
			if (axis === 0) gl.scissor(first, 0, n, MAP_SIZE);
			else gl.scissor(0, first, MAP_SIZE, n);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			left -= n;
			first = 0;
		}
	}
	return {
		texture,
		/**
		 * Brings the map to where the eye is now, its texels fixed to the world so the shadows do not
		 * swim. It wraps round, so as the eye moves only the strips coming into reach are drawn: a
		 * little each frame, never the whole map at once (which would make every few frames slow, a
		 * stutter).
		 */
		follow(land: FlightCountry, pose: FlightPose): MapPlace {
			const texel = MAP_SPAN / MAP_SIZE;
			const perTile = TILE / texel;
			const over: [number, number] = [
				Math.round(pose.x / texel) + pose.tile[0] * perTile,
				Math.round(pose.z / texel) + pose.tile[1] * perTile,
			];
			const last = drawn?.land === land ? drawn.at : undefined;
			const whole =
				!last ||
				Math.abs(over[0] - last[0]) >= MAP_SIZE ||
				Math.abs(over[1] - last[1]) >= MAP_SIZE;
			if (whole || over[0] !== last![0] || over[1] !== last![1]) {
				const map = programs.of(`${land} map`, mapUniforms);
				gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
				gl.viewport(0, 0, MAP_SIZE, MAP_SIZE);
				gl.disable(gl.DEPTH_TEST);
				gl.useProgram(map.program);
				const start = [over[0] - MAP_SIZE / 2, over[1] - MAP_SIZE / 2];
				gl.uniform2i(
					map.at.uMapStart!,
					wrap(start[0]!, MAP_SIZE),
					wrap(start[1]!, MAP_SIZE),
				);
				gl.uniform2i(
					map.at.uMapFrom!,
					start[0]! - pose.tile[0] * perTile,
					start[1]! - pose.tile[1] * perTile,
				);
				gl.uniform2i(map.at.uNoiseTile!, pose.tile[0], pose.tile[1]);
				standing.set(map.at, land, pose);
				gl.bindVertexArray(empty);
				if (whole) gl.drawArrays(gl.TRIANGLES, 0, 3);
				else {
					gl.enable(gl.SCISSOR_TEST);
					for (const axis of [0, 1] as const) {
						const moved = over[axis] - last![axis];
						if (moved > 0) strip(axis, last![axis] + MAP_SIZE / 2, moved);
						else if (moved < 0) strip(axis, over[axis] - MAP_SIZE / 2, -moved);
					}
					gl.disable(gl.SCISSOR_TEST);
				}
				drawn = { land, at: over };
			}
			return {
				centre: [
					(over[0] - pose.tile[0] * perTile) * texel,
					(over[1] - pose.tile[1] * perTile) * texel,
				],
				shift: [
					wrap(pose.tile[0] * TILE, MAP_SPAN),
					wrap(pose.tile[1] * TILE, MAP_SPAN),
				],
			};
		},
		dispose() {
			gl.deleteTexture(texture);
			gl.deleteFramebuffer(frame);
		},
	};
}
export type HeightMap = ReturnType<typeof createHeightMap>;
