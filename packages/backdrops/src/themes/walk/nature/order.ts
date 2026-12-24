import { randomOf } from "../../../parts/megacity/writer";
import { countries, dressesOf } from "./groves";
import {
	scenes,
	viewNames,
	views,
	type Call,
	type DressName,
	type FormName,
	type SceneKind,
	type SceneName,
	type Side,
	type UniqueName,
	type ViewName,
} from "./kinds";

/** No scene comes again within so many. */
const APART = 3;
/** One of so many is taken of those that can come: those longest not seen. */
const CHOICE = 3;
/** Metres in which the same unique thing is not met twice, where that can be helped. */
const NOT_AGAIN = 2000;

/** Trees and rocks stand so close there that little is seen of the far view: one never comes to the view to keep to by these. */
const CLOSE_IN: readonly SceneName[] = ["stream", "waterfall"];

/** What a walk is kept to: the country of one far view, or, for pictures and tests, these scenes by turns. */
export type Only = ViewName | readonly (Partial<Call> & { scene: SceneName })[];

/**
 * Which scene follows which. No scene comes again within the next three; one that is shut in, open on one side or
 * open all round is followed by one that is not, so that every one is seen to be another; nor does the land about two
 * in a row lie alike; every second or third has something there is only one of; and the far view changes in a scene
 * that is shut in, where it cannot be seen; where one keeps to a view, only what grows there changes. With `past`
 * all views come by turns until, more than so many metres along, one comes to that view from another. The same seed
 * gives the same order.
 */
export function createOrder(seed: number, only?: Only, past?: number) {
	const kept = typeof only === "string" ? only : undefined;
	let keeps = !!kept && past === undefined;
	const scripted = typeof only === "string" ? undefined : only;
	const random = randomOf(seed, 733);
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	const between = ([a, b]: readonly [number, number]) => a + random() * (b - a);
	const before: SceneName[] = [];
	const worn = new Map<SceneName, string>();
	/** Where each scene was last met. */
	const seenAt = new Map<SceneName, number>();
	/** Where each unique thing was last met. */
	const met = new Map<UniqueName, number>();
	let view: ViewName = keeps ? kept! : pick(viewNames);
	let side: Side = random() < 0.5 ? 1 : -1;
	let until = between(views[view].long);
	/** How the land lies about the last scene. */
	let form: FormName = "own";
	/** Scenes to go to the next unique thing, and since the last. */
	let due = Math.floor(random() * 3);
	let since = 0;
	let turn = 0;
	/** The last scene led into the view to keep to. */
	let comes = false;
	/** How often the far view has changed, or would have: the two countries of each come by turns. */
	let stretch = 0;
	const countryOf = (name: ViewName) => countries[name][(seed + stretch) % 2]!;

	/** `fits`: whether the way can come to that scene from where it is, `s` metres on. */
	function next(s: number, fits: (scene: SceneName) => boolean): Call {
		if (scripted) {
			const asked = scripted[turn++ % scripted.length]!;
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
				form: kind.forms[0],
				joint: false,
				...asked,
			};
		}
		const open = (name: SceneName) => scenes[name].open;
		const last = before.at(-1);
		const barred = last && open(last);
		const all = views[view].scenes.filter(
			(name) => name !== last && !(comes && CLOSE_IN.includes(name)),
		);
		const apart = all.filter(
			(name) => !before.slice(-APART).includes(name) && open(name) !== barred,
		);
		const can = [apart.filter(fits), apart, all.filter(fits), all].find(
			(list) => list.length,
		)!;
		/** The view to go over into, where it is time for the one to keep to. */
		const to = kept && !keeps && view !== kept && s > past! ? kept : undefined;
		const shut =
			s > until
				? can.filter(
						(name) =>
							open(name) === "closed" &&
							(!to || views[to].scenes.includes(name)),
					)
				: [];
		const fresh = (name: SceneName) =>
			scenes[name].uniques.some(
				(own) => s - (met.get(own) ?? Number.NEGATIVE_INFINITY) > NOT_AGAIN,
			);
		const from = shut.length ? shut : can;
		const better = due === 0 ? from.filter(fresh) : from;
		const old = (name: SceneName) => seenAt.get(name) ?? -1;
		const scene = pick(
			(better.length ? better : from)
				.toSorted((a, b) => old(a) - old(b))
				.slice(0, CHOICE),
		);
		seenAt.set(scene, s);
		const { long, dresses, uniques } = scenes[scene];
		const { forms }: SceneKind = scenes[scene];
		const country = countryOf(view);
		// The woods wear what grows there; all else has other clothes on when it comes again.
		const other = (name: string) => name !== worn.get(scene);
		const own: readonly DressName[] =
			scene === "woods" ? dressesOf(country) : dresses;
		const changes = shut.length > 0;
		const joint = changes && !keeps;
		// (By the sea, and where one comes to it or leaves it, no land falls away but to the sea.)
		const inland = view !== "seaside" && !joint;
		const lies = forms.filter(
			(name) =>
				(inland || name !== "crest") && (name === "own" || name !== form),
		);
		form = lies.length ? pick(lies) : forms[0];
		const call: Call = {
			scene,
			view,
			country,
			side,
			dress: pick(own.some(other) ? own.filter(other) : own),
			long: between(long),
			form,
			joint,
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
		if (joint) {
			view =
				to ??
				pick(
					viewNames.filter(
						(name) => name !== view && views[name].scenes.includes(scene),
					),
				);
			keeps = !!to;
			side = random() < 0.5 ? 1 : -1;
		}
		comes = joint && keeps;
		if (changes) {
			stretch++;
			until = s + call.long + between(views[view].long);
		}
		return call;
	}
	return { next };
}
