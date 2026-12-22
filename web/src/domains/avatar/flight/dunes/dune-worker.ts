import type { Stock } from "../../mountains";
import { erode } from "../../mountains/erosion";
import { mapsOf } from "../../mountains/maps";
import { serve } from "../../making";
import { greatDunes, smallDunes, type GreatDune } from "./kinds";
import { picturesOf, type Pictures } from "./pictures";
import { ripplePicture } from "./ripples";
import { grow } from "./sand";

/** One square asked for: great dunes, the small ones, a rock, or ripples. */
export type DesertOrder =
	| { what: "great"; name: GreatDune; seed: number }
	| { what: "small"; seed: number }
	| ({ what: "rock" } & Stock)
	| { what: "ripples"; seed: number };

function made(order: DesertOrder): Pictures {
	if (order.what === "rock") {
		const { levels, height } = mapsOf(
			erode(order.kind, order.seed, order.cells),
		);
		return { layers: [levels], height };
	}
	if (order.what === "ripples")
		return { layers: [ripplePicture(order.seed)], height: new Float32Array(0) };
	return order.what === "great"
		? picturesOf(grow(greatDunes[order.name], order.seed), true)
		: picturesOf(grow(smallDunes, order.seed), false);
}

serve<DesertOrder, Pictures>((order) => {
	const pictures = made(order);
	const { layers, height, room } = pictures;
	return {
		made: pictures,
		memory: [...layers.flat(), height, ...(room ? [room] : [])].map(
			(part) => part.buffer,
		),
	};
});
