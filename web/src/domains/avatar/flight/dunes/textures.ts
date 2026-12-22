import {
	createRangeTextures,
	rangeUniforms,
	type Layout,
} from "../../mountains";
import { makeAll } from "../../making";
import { createPictureStack } from "../../picture-stack";
import type { DesertOrder } from "./dune-worker";
import { greatDunes, smallDunes } from "./kinds";
import { rockStock } from "./outcrops";
import type { Pictures } from "./pictures";
import { RIPPLE_CELLS } from "./ripples";
import { FIELD, fieldsAround, greatNames, type SandHeights } from "./sea";

export const desertUniforms = [
	"uDunes",
	"uSmallDunes",
	"uFields",
	"uFirstField",
	...rangeUniforms,
	"uRipples",
] as const;

/** The seeds the dunes were chosen by. */
const seeds = { waves: 7, backs: 7, crescents: 7, small: 7, ripples: 3 };
const orders: readonly DesertOrder[] = [
	...greatNames.map(
		(name) => ({ what: "great", name, seed: seeds[name] }) as const,
	),
	{ what: "small", seed: seeds.small },
	...rockStock.map((rock) => ({ what: "rock", ...rock }) as const),
	{ what: "ripples", seed: seeds.ripples },
];
const smallAt = greatNames.length;

const rocksFrom = smallAt + 1;
const ripplesAt = rocksFrom + rockStock.length;

const open = () =>
	new Worker(new URL("./dune-worker.ts", import.meta.url), { type: "module" });

/** What the page keeps of the desert once it is made: the dunes' heights and the rocks'. */
export type DesertHeights = { dunes: SandHeights; rocks: Float32Array[] };

/**
 * The desert on the graphics card, for programs holding ./sea.ts and ./outcrops.ts: the squares
 * of dunes and the rocks, sent up as they are made; and which fields and rocks lie round the eye.
 * `made` gets the heights for the page's own use, once all are there.
 */
export function createDesertTextures(
	gl: WebGL2RenderingContext,
	anisotropy: EXT_texture_filter_anisotropic | null,
	made: (heights: DesertHeights) => void,
) {
	let stopMaking: (() => void) | undefined;
	const great: Float32Array[] = [];
	const room: Float32Array[] = [];
	const rocks: Float32Array[] = [];
	let small: Float32Array = new Float32Array(1);
	/** Which of the orders are there. */
	const drawn = new Set<number>();
	const squares = (side: number, layers: number) =>
		createPictureStack(gl, { side, layers, wrap: gl.REPEAT, anisotropy });
	/** The great dunes and the small ones, two pictures each; the ripples. */
	const greatStack = squares(greatDunes.waves.cells, smallAt * 2);
	const smallStack = squares(smallDunes.cells, 2);
	const ripples = squares(RIPPLE_CELLS, 1);
	const standing = createRangeTextures(
		gl,
		rockStock,
		anisotropy,
		(index, height) => {
			rocks[index] = height;
		},
	);
	/** Round which cell the fields lie. */
	let fieldsAt = "";
	let fields: ReturnType<typeof fieldsAround> | undefined;

	function take(index: number, { layers, height, room: free }: Pictures) {
		if (gl.isContextLost()) return;
		if (index < smallAt) {
			layers.forEach((levels, k) => greatStack.put(index * 2 + k, levels));
			great[index] = height;
			room[index] = free!;
		} else if (index === smallAt) {
			layers.forEach((levels, k) => smallStack.put(k, levels));
			small = height;
		} else if (index < ripplesAt)
			standing.take(index - rocksFrom, { levels: layers[0]!, height });
		else ripples.put(0, layers[0]!);
		drawn.add(index);
		if (drawn.size === orders.length)
			made({ dunes: { great, room, small }, rocks });
	}
	return {
		/** Whether all of the desert can be drawn. */
		get whole() {
			return drawn.size === orders.length;
		},
		/** Has the desert made, once: some seconds' work, off the page's thread; `done` once it is. */
		make(done: () => void, failed: () => void) {
			if (stopMaking) return;
			let broken = false;
			const stop = makeAll<DesertOrder, Pictures>(
				open,
				orders,
				(index, pictures) => {
					take(index, pictures);
					if (drawn.size === orders.length) done();
				},
				// (Asked for again, it is made anew.)
				() => {
					broken = true;
					stopMaking = undefined;
					failed();
				},
			);
			if (!broken) stopMaking = stop;
		},
		/**
		 * The desert for the program in use, its rocks standing as `rocksAt` says, on `unit` and the
		 * three after it, and the ripples on the fifth after it if it draws them; the eye at `x`, `z`
		 * counted from absolute metres `fromX`, `fromZ`, as the program counts its places.
		 */
		set(
			at: Partial<Record<string, WebGLUniformLocation | null>>,
			rocksAt: Layout,
			x: number,
			z: number,
			fromX: number,
			fromZ: number,
			unit: number,
		) {
			const key = `${fromX} ${fromZ} ${Math.floor((fromX + x) / FIELD - 0.5)} ${Math.floor((fromZ + z) / FIELD - 0.5)}`;
			if (!fields || key !== fieldsAt) {
				fieldsAt = key;
				fields = fieldsAround(fromX + x, fromZ + z, fromX, fromZ);
			}
			for (const [on, { texture }] of [
				[0, greatStack],
				[1, smallStack],
				[5, ripples],
			] as const) {
				gl.activeTexture(gl.TEXTURE0 + unit + on);
				gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture ?? null);
			}
			standing.set(at, rocksAt, x, z, fromX, fromZ, unit + 2);
			gl.uniform1i(at.uDunes ?? null, unit);
			gl.uniform1i(at.uSmallDunes ?? null, unit + 1);
			gl.uniform1i(at.uRipples ?? null, unit + 5);
			gl.uniform4fv(at.uFields ?? null, fields.data);
			gl.uniform2fv(at.uFirstField ?? null, fields.first);
		},
		/** Calls off the making; safe with the context lost. */
		stop() {
			stopMaking?.();
		},
		dispose() {
			for (const stack of [greatStack, smallStack, ripples]) stack.dispose();
			standing.dispose();
		},
	};
}
export type DesertTextures = ReturnType<typeof createDesertTextures>;
