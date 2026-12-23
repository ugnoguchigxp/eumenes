import { serve } from "../making";
import { buildBarkData } from "./bark";
import {
	growTree,
	pictureOn,
	sprigForms,
	type TreeMade,
	type TreeOrder,
} from "./orders";
import { species } from "./species";
import { paintSpray } from "./sprays";

function made(order: TreeOrder): TreeMade {
	if (order.what === "bark") return buildBarkData();
	if (order.what === "spray")
		return paintSpray(order.tile, pictureOn(order.tile));
	if (order.what === "tree") return growTree(species[order.model]!);
	return sprigForms(order.tile);
}

/** The memory of all the lists of numbers in it, each once. */
function memoryOf(value: unknown, all = new Set<ArrayBufferLike>()) {
	if (ArrayBuffer.isView(value)) all.add(value.buffer);
	else if (value && typeof value === "object")
		for (const part of Object.values(value)) memoryOf(part, all);
	return all;
}

/** Everything trees are drawn from, a part at a time: a second and more of work, off the page's thread. */
serve<TreeOrder, TreeMade>((order) => {
	const part = made(order);
	return { made: part, memory: [...memoryOf(part)] };
});
