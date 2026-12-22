import { createRangeTextures, rangeUniforms, type Layout } from "../mountains";
import { makeAll } from "../making";
import { createPictureStack } from "../picture-stack";
import type { DuneOrder } from "./dune-worker";
import { greatDunes, smallDunes } from "./kinds";
import { rockStock } from "./outcrops";
import type { Pictures } from "./pictures";
import { RIPPLE_CELLS } from "./ripples";
import { FIELD, fieldsAround, greatNames, type SandHeights } from "./sea";

export const duneUniforms = [
	"uDunes",
	"uSmallDunes",
	"uFields",
	"uFirstField",
	...rangeUniforms,
	"uRipples",
] as const;

/** The seeds the dunes were chosen by. */
const seeds = { waves: 7, backs: 7, crescents: 7, small: 7, ripples: 3 };
const orders: readonly DuneOrder[] = [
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

/** What the page keeps once all is made: the dunes' heights and the rocks'. */
export type DuneHeights = { dunes: SandHeights; rocks: Float32Array[] };

/**
 * The sand sea on the graphics card, for programs holding ./sea.ts and ./outcrops.ts: the squares
 * of dunes and the rocks, sent up as they are made; and which fields and rocks lie round the eye.
 * `made` gets the heights for the page's own use, once all are there.
 */
export function createDuneTextures(
	gl: WebGL2RenderingContext,
	anisotropy: EXT_texture_filter_anisotropic | null,
	made: (heights: DuneHeights) => void,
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
	/** Which fields lie round the eye, for `uFields` and `uFirstField`; and whether they are others than before. */
	function aim(x: number, z: number, fromX: number, fromZ: number) {
		const key = `${fromX} ${fromZ} ${Math.floor((fromX + x) / FIELD - 0.5)} ${Math.floor((fromZ + z) / FIELD - 0.5)}`;
		const moved = !fields || key !== fieldsAt;
		if (!fields || moved) {
			fieldsAt = key;
			fields = fieldsAround(fromX + x, fromZ + z, fromX, fromZ);
		}
		return { fields, moved };
	}
	return {
		/** Whether all of it can be drawn. */
		get whole() {
			return drawn.size === orders.length;
		},
		/** Has it made, once: some seconds' work, off the page's thread; `sent` after each picture, `done` after the last. */
		make(done: () => void, failed: () => void, sent?: () => void) {
			if (stopMaking) return;
			let broken = false;
			const stop = makeAll<DuneOrder, Pictures>(
				open,
				orders,
				(index, pictures) => {
					take(index, pictures);
					sent?.();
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
		/** What is on the graphics card: the dunes, great and small, the ripples, and the rocks. */
		get pictures() {
			return {
				uDunes: greatStack.texture,
				uSmallDunes: smallStack.texture,
				uRipples: ripples.texture,
				uMassifs: standing.pictures,
				uSites: standing.sites,
			};
		},
		/** As `set`, for a program whose values someone else hands over; whether any are others than before. */
		aim(rocksAt: Layout, x: number, z: number, fromX: number, fromZ: number) {
			const { moved } = aim(x, z, fromX, fromZ);
			return standing.aim(rocksAt, x, z, fromX, fromZ) || moved;
		},
		get fields() {
			return fields;
		},
		/** The corner the rocks' cells are counted from, and their size. */
		get cells() {
			return standing.cells;
		},
		/**
		 * The sand sea for the program in use, its rocks standing as `rocksAt` says, on `unit` and the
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
			const { data, first } = aim(x, z, fromX, fromZ).fields;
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
			gl.uniform4fv(at.uFields ?? null, data);
			gl.uniform2fv(at.uFirstField ?? null, first);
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
export type DuneTextures = ReturnType<typeof createDuneTextures>;
