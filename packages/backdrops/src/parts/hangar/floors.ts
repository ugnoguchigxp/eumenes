import {
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RedFormat,
	RepeatWrapping,
} from "three";
import { BLOCK } from "../megacity/kinds";
import { buildHangar } from "./block";
import { DARK, DARK_ACROSS, createDark, type Form } from "./contact";
import { DEEP, isHall, type HangarRoad } from "./kinds";
import type { HangarShapes } from "./load";
import { partNames, rightOf, sides } from "./machines";

/** All that machines are put up of. (Not the armour that was taken off them.) */
const ofMachines: ReadonlySet<string> = new Set(
	[...partNames, ...sides.map(rightOf), "hatchopen"].filter(
		(name) => !name.startsWith("plate"),
	),
);
/** How dark the floors of the scrapyards and the halls are below what is there (./contact.ts): a picture that is filled in as their blocks are built. */
export function createFloors(shapes: HangarShapes) {
	const wide = DARK.every * DARK.fine;
	const data = new Uint8Array(wide * DARK_ACROSS);
	const dark = new DataTexture(data, wide, DARK_ACROSS, RedFormat);
	dark.wrapS = RepeatWrapping;
	dark.magFilter = LinearFilter;
	dark.minFilter = LinearMipmapLinearFilter;
	dark.generateMipmaps = true;
	dark.needsUpdate = true;
	const forms = new Map<string, Form>();
	const formOf = (name: string) => {
		// (Below a machine the floor is dark as it is: ./wall-glsl.ts.)
		if (ofMachines.has(name)) return;
		const known = forms.get(name);
		if (known) return known;
		const { near } = shapes[name as keyof HangarShapes];
		const place = near.getAttribute("position");
		const form = {
			place: Array.from({ length: place.count }, (_, i) => [
				place.getX(i),
				place.getY(i),
				place.getZ(i),
			]).flat(),
			faces: near.index!.array,
		};
		forms.set(name, form);
		return form;
	};
	/** The rooms near by, by where they begin, on `way`. */
	const rooms = new Map<number, ReturnType<typeof createDark>>();
	let way: HangarRoad | undefined;
	return {
		dark,
		/** Any block of the way. */
		build(road: HangarRoad, index: number, coarse: boolean) {
			const block = buildHangar(road, index, coarse);
			const { district, from } = road.stretches(
				index * BLOCK,
				(index + 1) * BLOCK,
			)[0]!;
			if (coarse || !(isHall(district) || district === "scrap")) return block;
			if (way !== road) rooms.clear();
			way = road;
			for (const past of rooms.keys())
				if (Math.abs(past - from) >= DARK.every) rooms.delete(past);
			let room = rooms.get(from);
			if (!room) {
				const { heading, y } = road.at(from + 1);
				const level = district === "gantry" ? y - DEEP : y;
				room = createDark(formOf, { from, heading, level });
				rooms.set(from, room);
			}
			// (It writes over all that an earlier room has left there.)
			const at = index - from / BLOCK;
			const { first, long, dark: own } = room.add(block, at);
			const to = (from % DARK.every) * DARK.fine + first;
			for (let row = 0; row < DARK_ACROSS; row++)
				for (let i = 0; i < long; i++)
					data[row * wide + ((to + i) % wide)] = own[row * long + i]!;
			dark.needsUpdate = true;
			return block;
		},
		dispose: () => dark.dispose(),
	};
}
