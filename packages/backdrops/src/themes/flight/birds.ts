import { birdPose } from "../../parts/birds/glsl";
import { birdNames, type BirdName } from "../../parts/birds/kinds";
import type { BirdStock } from "../../parts/birds/load";
import {
	aboutIn,
	createPassing,
	ROOM,
	type Haunt,
	type Passage,
} from "../../parts/birds/passing";
import { BONES, ROW, writePoses, type Rows } from "../../parts/birds/poses";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { TILE } from "../../parts/noise";
import { flying, type FlightPose } from "./course";
import type { FlightCountry } from "./environment";
import { clouds, heightAt } from "./ground";
import { air, header } from "./shaders";

/**
 * The birds seen from the flight (../../parts/birds). It is six times as fast as they are, and more: they are
 * carried along with it for a good part, so that a flock comes nearer, goes by off to one side and
 * falls behind in some ten seconds, not in one.
 */
export const flightPassage: Passage = {
	gap: [12, 34],
	most: 2,
	reach: 210,
	distance: 0.8,
	crowd: 1.7,
	slope: [-0.1, 0.2],
	along: 0.75,
};

/** Each country's birds, and how lively its sky is. */
const flocks: Record<
	FlightCountry,
	{ birds: Partial<Record<BirdName, number>>; lively: number }
> = {
	ocean: { birds: { gull: 1, blacktail: 1.4 }, lively: 1 },
	glacier: { birds: { gull: 1 }, lively: 0.7 },
	volcano: { birds: { kite: 1 }, lively: 0.3 },
	clouds: { birds: { kite: 2, crow: 1 }, lively: 0.5 },
	desert: { birds: { kite: 1 }, lively: 0.5 },
};

/** The top of what stands at (x, z), metres over the whole land. */
function topOf(land: FlightCountry, x: number, z: number) {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	const ground = heightAt(land, x - tx * TILE, z - tz * TILE, tx, tz);
	return land === "clouds" ? Math.max(ground, clouds.top) : ground;
}

export const birdVertex = /* glsl */ `${header}
layout(location = 0) in vec3 aCorner;
layout(location = 1) in vec3 aFacing;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aBone;
layout(location = 4) in vec4 aShare;
uniform mat4 uViewProj;
out vec3 vFromEye;
out vec3 vFacing;
out vec2 vUv;
${birdPose}
void main() {
	birdCorner(aCorner, aFacing, aBone, aShare, vFromEye, vFacing);
	vUv = aUv;
	gl_Position = uViewProj * vec4(vFromEye, 1.0);
}
`;
export const birdFragment = /* glsl */ `${header}
in vec3 vFromEye;
in vec3 vFacing;
in vec2 vUv;
uniform vec3 uCam;
uniform sampler2D uPicture;
out vec4 colour;
${air}
void main() {
	float dist = length(vFromEye);
	vec3 way = vFromEye / dist;
	vec3 n = normalize(vFacing);
	vec3 c = pow(texture(uPicture, vUv).rgb, vec3(2.2));
	c *= sunLight() * max(dot(n, uSunDir), 0.0) + ambientOn(n);
	colour = vec4(mix(c, hazeColour(way), 1.0 - exp(-airDepth(uCam, way, dist))), dist);
}
`;
/** What the birds' program takes besides the air's. */
export const birdUniforms = ["uPoses", "uFrom", "uPicture"] as const;
/** The units their pictures are read from: free while the ground, the ice and the palms are not being drawn. */
const POSES_UNIT = 1;
const PICTURE_UNIT = 2;

/** The birds on the graphics card. Nothing is there to draw until `take` has been given their files. */
export function createFlightBirds(gl: WebGL2RenderingContext, seed: number) {
	const passing = createPassing(flightPassage, seed);
	const data = new Float32Array(ROOM * ROW);
	const poses = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, poses);
	gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, BONES * 3, ROOM);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.bindTexture(gl.TEXTURE_2D, null);
	let stock: BirdStock | undefined;
	let drawn: ReturnType<typeof build> | undefined;
	let rows: Rows[] = [];
	let over: FlightCountry | undefined;
	/** Countries flown over before this one: each has birds of its own. */
	let before = 0;

	function build({ shapes, pictures }: BirdStock) {
		const made = birdNames.map((name) => {
			const shape = shapes[name];
			const vao = gl.createVertexArray();
			gl.bindVertexArray(vao);
			const buffers = (
				[
					[shape.position, 3],
					[shape.normal, 3],
					[shape.uv, 2],
					[shape.bone, 4],
					[shape.weight, 4],
				] as const
			).map(([values, size], slot) => {
				const buffer = gl.createBuffer();
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
				gl.enableVertexAttribArray(slot);
				const type = values instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT;
				gl.vertexAttribPointer(slot, size, type, false, 0, 0);
				return buffer;
			});
			const index = gl.createBuffer();
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, shape.index, gl.STATIC_DRAW);
			gl.bindVertexArray(null);
			const picture = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, picture);
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGBA,
				gl.RGBA,
				gl.UNSIGNED_BYTE,
				pictures[name],
			);
			gl.generateMipmap(gl.TEXTURE_2D);
			gl.texParameteri(
				gl.TEXTURE_2D,
				gl.TEXTURE_MIN_FILTER,
				gl.LINEAR_MIPMAP_LINEAR,
			);
			gl.bindTexture(gl.TEXTURE_2D, null);
			return {
				name,
				vao,
				buffers: [...buffers, index],
				picture,
				count: shape.index.length,
			};
		});
		return made;
	}
	return {
		take(given: BirdStock) {
			stock = given;
			drawn = build(given);
		},
		/** For one picture, `dt` seconds after the last, `half` the picture's width as an angle. */
		update(
			land: FlightCountry,
			{ tile, x, y, z, yaw }: FlightPose,
			light: Atmosphere,
			half: number,
			dt: number,
		) {
			if (!stock) return;
			if (over !== undefined && over !== land) passing.clear(seed + ++before);
			over = land;
			const eye = [tile[0] * TILE + x, y, tile[1] * TILE + z] as const;
			const forward = [Math.sin(yaw), -Math.cos(yaw)] as const;
			const { speed } = flying[land];
			const haunt: Haunt = {
				birds: flocks[land].birds,
				lively: flocks[land].lively * aboutIn(light),
				top: (x, z) => topOf(land, x, z),
			};
			const velocity = [forward[0] * speed, forward[1] * speed] as const;
			passing.update({ eye, forward, half, velocity }, haunt, dt);
			const birds = passing.birds();
			rows = writePoses(birds, stock.shapes, eye, data);
			if (!birds.length) return;
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, poses);
			gl.texSubImage2D(
				gl.TEXTURE_2D,
				0,
				0,
				0,
				BONES * 3,
				birds.length,
				gl.RGBA,
				gl.FLOAT,
				data,
			);
			gl.bindTexture(gl.TEXTURE_2D, null);
		},
		/** Metres to the nearest one in the picture, for tests. */
		get nearest() {
			return passing.nearest;
		},
		/** Whether there is any to draw. */
		get about() {
			return rows.length > 0;
		},
		/** Draws them for the program in use, whose places for `birdUniforms` are `at`. */
		draw(at: Record<string, WebGLUniformLocation | null>) {
			gl.activeTexture(gl.TEXTURE0 + POSES_UNIT);
			gl.bindTexture(gl.TEXTURE_2D, poses);
			gl.uniform1i(at.uPoses!, POSES_UNIT);
			gl.uniform1i(at.uPicture!, PICTURE_UNIT);
			gl.activeTexture(gl.TEXTURE0 + PICTURE_UNIT);
			for (const { name, from, count } of rows) {
				const bird = drawn?.find((one) => one.name === name);
				if (!bird) continue;
				gl.bindTexture(gl.TEXTURE_2D, bird.picture);
				gl.uniform1i(at.uFrom!, from);
				gl.bindVertexArray(bird.vao);
				gl.drawElementsInstanced(
					gl.TRIANGLES,
					bird.count,
					gl.UNSIGNED_SHORT,
					0,
					count,
				);
			}
			gl.activeTexture(gl.TEXTURE0);
		},
		dispose() {
			gl.deleteTexture(poses);
			for (const { vao, buffers, picture } of drawn ?? []) {
				gl.deleteVertexArray(vao);
				for (const buffer of buffers) gl.deleteBuffer(buffer);
				gl.deleteTexture(picture);
			}
		},
	};
}
