import { randomOf } from "../../../parts/megacity/writer";
import { countries, dressesOf } from "./groves";
import {
	scenes,
	viewNames,
	views,
	type Call,
	type DressName,
	type SceneName,
	type Side,
	type UniqueName,
	type ViewName,
} from "./kinds";

/** No scene comes again within so many. */
const APART = 3;
/** Metres in which the same unique thing is not met twice, where that can be helped. */
const NOT_AGAIN = 2000;

/** What a walk through chosen scenes only goes through, for pictures and tests: these by turns. */
export type Only = readonly (Partial<Call> & { scene: SceneName })[];

/**
 * Which scene follows which. No scene comes again within the next three; never more than two that are shut
 * in, or open all round, one after another; every second or third has something there is only one of; and
 * the far view changes in a scene that is shut in, where it cannot be seen. The same seed gives the same order.
 */
export function createOrder(seed: number, only?: Only) {
	const random = randomOf(seed, 733);
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	const between = ([a, b]: readonly [number, number]) => a + random() * (b - a);
	const before: SceneName[] = [];
	const worn = new Map<SceneName, string>();
	/** Where each unique thing was last met. */
	const met = new Map<UniqueName, number>();
	let view: ViewName = pick(viewNames);
	let side: Side = random() < 0.5 ? 1 : -1;
	let until = between(views[view].long);
	/** Scenes to go to the next unique thing, and since the last. */
	let due = Math.floor(random() * 3);
	let since = 0;
	let turn = 0;
	/** How often the far view has changed: the two countries of each come by turns. */
	let stretch = 0;
	const countryOf = (name: ViewName) => countries[name][(seed + stretch) % 2]!;

	/** `fits`: whether the way can come to that scene from where it is, `s` metres on. */
	function next(s: number, fits: (scene: SceneName) => boolean): Call {
		if (only) {
			const asked = only[turn++ % only.length]!;
			const kind = scenes[asked.scene];
			const seen =
				asked.view ??
				viewNames.find((name) => views[name].scenes.includes(asked.scene))!;
			return {
				view: seen,
				country: countryOf(seen),
				side: 1,
				dress: kind.dresses[0],
				long: (kind.long[0] + kind.long[1]) / 2,
				joint: false,
				...asked,
			};
		}
		const open = (name: SceneName) => scenes[name].open;
		const [last, one] = [before.at(-1), before.at(-2)];
		const barred =
			last && one && open(last) === open(one) && open(last) !== "half"
				? open(last)
				: undefined;
		const all = views[view].scenes.filter((name) => name !== last);
		const apart = all.filter(
			(name) => !before.slice(-APART).includes(name) && open(name) !== barred,
		);
		const can = [apart.filter(fits), apart, all.filter(fits), all].find(
			(list) => list.length,
		)!;
		const shut = s > until ? can.filter((name) => open(name) === "closed") : [];
		const fresh = (name: SceneName) =>
			scenes[name].uniques.some(
				(own) => s - (met.get(own) ?? Number.NEGATIVE_INFINITY) > NOT_AGAIN,
			);
		const from = shut.length ? shut : can;
		const better = due === 0 ? from.filter(fresh) : from;
		const scene = pick(better.length ? better : from);
		const { long, dresses, uniques } = scenes[scene];
		const country = countryOf(view);
		// The woods wear what grows there; all else has other clothes on when it comes again.
		const other = (name: string) => name !== worn.get(scene);
		const own: readonly DressName[] =
			scene === "woods" ? dressesOf(country) : dresses;
		const call: Call = {
			scene,
			view,
			country,
			side,
			dress: pick(own.some(other) ? own.filter(other) : own),
			long: between(long),
			joint: shut.length > 0,
		};
		since++;
		// (Nothing here that is new, and only the second scene since the last: the third has it instead.)
		if (due > 0) due--;
		else if (fresh(scene) || since > 2) {
			const seen = (own: UniqueName) => met.get(own) ?? -1;
			call.unique = [...uniques].sort((a, b) => seen(a) - seen(b))[0]!;
			met.set(call.unique, s);
			due = random() < 0.5 ? 1 : 2;
			since = 0;
		}
		before.push(scene);
		if (before.length > APART) before.shift();
		worn.set(scene, call.dress);
		if (call.joint) {
			view = pick(
				viewNames.filter(
					(name) => name !== view && views[name].scenes.includes(scene),
				),
			);
			side = random() < 0.5 ? 1 : -1;
			stretch++;
			until = s + call.long + between(views[view].long);
		}
		return call;
	}
	return { next };
}
