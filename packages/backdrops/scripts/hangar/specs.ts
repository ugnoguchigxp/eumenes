/** What each of the machine's files has to be like: ./make.ts makes them so, and the tests hold the files to it. */
import { goodNames } from "../../src/parts/hangar/goods";
import {
	partNames,
	piecesOf,
	slots,
	type Machine,
} from "../../src/parts/hangar/machines";
import {
	distances,
	readProp,
	Stuff,
	type Distance,
} from "../../src/parts/megacity/load";
import { smelterNames } from "../../src/parts/hangar/smelter";
import { wreckNames } from "../../src/parts/hangar/wrecks";

/** No file may be larger, in bytes. */
export const MOST = 40_000;
/** Nor may a whole machine have more triangles, near by, some way off and from afar. */
export const TRIANGLES: Readonly<Record<Distance, number>> = {
	near: 48_000,
	mid: 12_000,
	far: 3_200,
};
/** The machine as it may stand: closed, its hatch open, all its armour off. */
const stands: Readonly<Record<string, Machine>> = {
	closed: { off: new Set(), open: false },
	open: { off: new Set(), open: true },
	bare: { off: new Set(slots), open: false },
};

/** Reads the files as a browser does, and says what is not as it has to be. */
export async function faultsOf(files: Readonly<Record<string, Uint8Array>>) {
	const faults: string[] = [];
	const counts: Record<string, Record<Distance, number>> = {};
	for (const name of [
		...partNames,
		...goodNames,
		...wreckNames,
		...smelterNames,
	]) {
		const bytes = files[name];
		if (!bytes) {
			faults.push(`${name}: no file`);
			continue;
		}
		if (bytes.length > MOST)
			faults.push(`${name}: ${bytes.length} bytes, over ${MOST}`);
		const shape = await readProp(name, bytes.slice().buffer);
		counts[name] = { near: 0, mid: 0, far: 0 };
		for (const distance of distances) {
			const one = shape[distance];
			counts[name][distance] = one.getIndex()!.count / 3;
			if (
				Object.values(one.attributes).some(
					({ array }) => !array.every(Number.isFinite),
				)
			)
				faults.push(`${name}: ${distance}: not a number`);
			const look = one.getAttribute("aLook");
			for (let i = 0; i < look.count; i++)
				if (Math.floor(look.getX(i)) === Stuff.picture) {
					faults.push(`${name}: ${distance}: a picture`);
					break;
				}
			one.dispose();
		}
	}
	if (faults.length) return faults;
	for (const [stand, machine] of Object.entries(stands))
		for (const distance of distances) {
			const all = piecesOf(machine).reduce(
				(sum, piece) =>
					sum +
					counts[
						piece === "hatchopen" ? "hatch" : piece.replace("_right", "")
					]![distance],
				0,
			);
			if (all > TRIANGLES[distance])
				faults.push(
					`${stand}: ${distance}: ${all} triangles, over ${TRIANGLES[distance]}`,
				);
		}
	return faults;
}
