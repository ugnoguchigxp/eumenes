/**
 * What the shops are furnished with, baked once (./shop-glsl.ts shows it behind their fronts). Above
 * lie the deep stores' pictures (./store-sheet.ts), and in the lowest 2048×1024 those of the others:
 * the back walls (four kinds across, two of each one above the other, 3 m by 3.2 m each), under them
 * what stands in the room (3 m by 1.5 m each) and four flat shapes (0.9 m by 1.8 m each). On the walls
 * and the furniture alpha three quarters marks what shines by itself.
 */
import type { Roll } from "./room-brush";
import { roomCounters, roomCutouts } from "./room-fittings";
import { clinic } from "./room-clinic";
import { eatery } from "./room-eatery";
import { lodging } from "./room-lodging";
import { workshop } from "./room-workshop";
import { rolls } from "./sign-brush";
import { cakes, cups, lounge, menu, seats } from "./store-cafe";
import {
	cards,
	chemist,
	fridge,
	gondola,
	medicine,
	shelves,
	till,
} from "./store-goods";
import { SHEET, cells, type CellName } from "./store-sheet";
import { bags, figures, garments, mirrors, names, niches } from "./store-wear";

type C = CanvasRenderingContext2D;
/** In the order of `Shop`. */
const walls = [eatery, workshop, clinic, lodging];

const stores: Record<CellName, (g: C, r: Roll) => void> = {
	fridge,
	shelves,
	niches,
	mirrors,
	menu,
	lounge,
	medicine,
	gondola,
	chemist,
	figures,
	garments,
	seats,
	till,
	cakes,
	cards,
	cups,
	bags,
	names,
};

export function drawRooms(): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.width = SHEET.wide;
	canvas.height = SHEET.high;
	const g = canvas.getContext("2d")!;
	const below = SHEET.high - SHEET.rooms;
	/** Draws in metres from the lower left of the tile, up being up. */
	const tile = (
		x: number,
		y: number,
		wide: number,
		high: number,
		metres: readonly [number, number],
		draw: (g: C) => void,
	) => {
		g.save();
		g.beginPath();
		g.rect(x, y, wide, high);
		g.clip();
		g.setTransform(wide / metres[0], 0, 0, -high / metres[1], x, y + high);
		draw(g);
		g.restore();
	};
	for (const [kind, pair] of walls.entries())
		for (const [variant, wall] of pair.entries())
			tile(kind * 512, below + variant * 384, 512, 384, [3, 3.2], (at) =>
				wall(at, rolls(kind * 2 + variant + 21)),
			);
	for (const [kind, counter] of roomCounters.entries())
		tile(kind * 384, below + 768, 384, 256, [3, 1.5], (at) =>
			counter(at, rolls(kind + 41)),
		);
	for (const [i, cutout] of roomCutouts.entries())
		tile(1536 + i * 128, below + 768, 128, 256, [0.9, 1.8], cutout);
	for (const [i, name] of (Object.keys(cells) as CellName[]).entries()) {
		const [x, y, w, h, wide, high] = cells[name];
		tile(x, y, w, h, [wide, high], (at) => stores[name](at, rolls(i + 201)));
	}
	return canvas;
}
