import type { Stock } from "../mountains";
import { erode } from "../mountains/erosion";
import { mapsOf } from "../mountains/maps";
import { keeping } from "../keeping";
import { serve } from "../making";
import { greatDunes, smallDunes, type GreatDune } from "./kinds";
import { picturesOf, type Pictures } from "./pictures";
import { RIPPLE_CELLS, ripplePicture } from "./ripples";
import { grow, type DuneKind } from "./sand";

/** One square asked for: great dunes, the small ones, a rock, or ripples. */
export type DuneOrder =
	| { what: "great"; name: GreatDune; seed: number }
	| { what: "small"; seed: number }
	| ({ what: "rock" } & Stock)
	| { what: "ripples"; seed: number };

/** What takes seconds is kept: the heights that rivers and the wind leave, and the ripples. */
const kept = keeping("dunes");
const heights = async (
	order: DuneOrder,
	cells: number,
	make: () => Float32Array,
) =>
	new Float32Array(
		await kept(
			JSON.stringify(order),
			cells * cells * Float32Array.BYTES_PER_ELEMENT,
			() => make() as Float32Array<ArrayBuffer>,
		),
	);

async function dunesOf(order: DuneOrder & { seed: number }, kind: DuneKind) {
	const height = await heights(
		order,
		kind.cells,
		() => grow(kind, order.seed).height,
	);
	return picturesOf(
		{ cells: kind.cells, metres: kind.size / kind.cells, height },
		order.what === "great",
	);
}

/** The ripples' picture and its smaller levels, kept one after the other. */
async function ripples(order: DuneOrder & { seed: number }) {
	const sides: number[] = [];
	for (let side = RIPPLE_CELLS; side >= 1; side /= 2) sides.push(side);
	const all = sides.reduce((sum, side) => sum + side * side * 4, 0);
	const bytes = all * Uint16Array.BYTES_PER_ELEMENT;
	const whole = await kept(JSON.stringify(order), bytes, () => {
		const made = new Uint16Array(all);
		let at = 0;
		for (const level of ripplePicture(order.seed)) {
			made.set(level, at);
			at += level.length;
		}
		return made;
	});
	let from = 0;
	return sides.map((side) => {
		const length = side * side * 4 * Uint16Array.BYTES_PER_ELEMENT;
		return new Uint16Array(whole.slice(from, (from += length)));
	});
}

async function made(order: DuneOrder): Promise<Pictures> {
	if (order.what === "rock") {
		const { kind, seed, cells } = order;
		const height = await heights(
			order,
			cells,
			() => erode(kind, seed, cells).height,
		);
		const maps = mapsOf({ size: cells, height });
		return { layers: [maps.levels], height: maps.height };
	}
	if (order.what === "ripples")
		return { layers: [await ripples(order)], height: new Float32Array(0) };
	return dunesOf(
		order,
		order.what === "great" ? greatDunes[order.name] : smallDunes,
	);
}

serve<DuneOrder, Pictures>(async (order) => {
	const pictures = await made(order);
	const { layers, height, room } = pictures;
	return {
		made: pictures,
		memory: [...layers.flat(), height, ...(room ? [room] : [])].map(
			(part) => part.buffer,
		),
	};
});
