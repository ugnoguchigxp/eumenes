/** Which machine stands in which bay of a hall, what of its armour is off, and where the gates are. */
import { BLOCK, type Side, type Tint } from "../megacity/kinds";
import { randomOf } from "../megacity/writer";
import { BAY, long } from "./kinds";
import { lower, slots, upper, type Machine, type Slot } from "./machines";

export type Bay = {
	side: Side;
	/** Metres from where the hall begins to its middle. */
	at: number;
	machine?: Machine;
	/** Its paint: some are dirtier than others, none has another colour. */
	tone: Tint;
};
export type Gate = {
	side: Side;
	/** Metres from where the hall begins to its middle. */
	at: number;
	/** Whether its inner door is open: one looks into the tunnel. */
	open: boolean;
};
export type Hall = { bays: readonly Bay[]; gates: readonly Gate[] };

/** How many of a hall's bays each state has: most of the machines are being worked on. */
export const shares = { worked: 8, whole: 2, bare: 1, empty: 1 } as const;
export type State = keyof typeof shares;
/** So many of those that have a hatch have it open. */
export const OPEN = 3;
/** Of a machine that is worked on, so many of its groups have their armour off. */
export const OFF = { least: 2, most: 5 } as const;

/** The hall that begins at `from`. Its bays are in the order in which one comes to them. */
export function hallOf(seed: number, from: number): Hall {
	const random = randomOf(seed, from, 613);
	const pick = (count: number) => Math.floor(random() * count);
	const shuffled = <T>(list: readonly T[]) => {
		const out = [...list];
		for (let i = out.length - 1; i > 0; i--) {
			const k = pick(i + 1);
			[out[i], out[k]] = [out[k]!, out[i]!];
		}
		return out;
	};
	// One gate to either side, a block apart; at least one of them stands open.
	const first: Side = random() < 0.5 ? 1 : -1;
	const shut = pick(3);
	const gates = ([first, -first] as Side[]).map((side, i) => ({
		side,
		at: (i + 1.5) * BLOCK,
		open: shut !== i,
	}));
	const places = Array.from({ length: long.gantry / BAY }, (_, i) =>
		([-1, 1] as const).map((side) => ({ side, at: (i + 0.5) * BAY })),
	)
		.flat()
		.filter(
			({ side, at }) =>
				!gates.some(
					(gate) => gate.side === side && Math.abs(gate.at - at) < BLOCK / 2,
				),
		);
	const states = shuffled(
		(Object.keys(shares) as State[]).flatMap((state) =>
			Array.from({ length: shares[state] }, () => state),
		),
	);
	// What one sees as one comes in is like the most of them.
	for (const [rare, until] of [
		["empty", 2],
		["bare", 4],
	] as const) {
		const at = states.indexOf(rare);
		if (at >= until) continue;
		const others = states.flatMap((state, i) =>
			i >= until && state === "worked" ? [i] : [],
		);
		const other = others[pick(others.length)]!;
		[states[at], states[other]] = [states[other]!, states[at]!];
	}
	const hatched = shuffled(
		states.flatMap((state, i) =>
			state === "worked" || state === "whole" ? [i] : [],
		),
	);
	// (One of them right where one comes in.)
	const near = hatched.findIndex((i) => i < 4);
	const open = new Set([
		hatched[near]!,
		...hatched.filter((_, i) => i !== near).slice(0, OPEN - 1),
	]);
	/** What is off: something of the body or the arms, and something of the legs. */
	const worked = (hatch: boolean) => {
		const all = OFF.least + pick(OFF.most - OFF.least + 1);
		const above = Math.max(1, Math.min(all - 1, 1 + pick(3)));
		const of = (list: readonly Slot[], count: number) => {
			const drawn = shuffled(
				list.filter((slot) => !(hatch && slot === "chest")),
			);
			// A head alone would hardly be seen.
			if (drawn[0] === "head") drawn.push(drawn.shift()!);
			return drawn.slice(0, count);
		};
		return new Set([...of(upper, above), ...of(lower, all - above)]);
	};
	const bays = places.map((place, i): Bay => {
		const state = states[i]!;
		const worn = 0.84 + random() * 0.2;
		const tone: Tint = [
			worn,
			worn * (0.985 + random() * 0.015),
			worn * (0.96 + random() * 0.03),
		];
		if (state === "empty") return { ...place, tone };
		const off: ReadonlySet<Slot> =
			state === "worked"
				? worked(open.has(i))
				: new Set(state === "bare" ? slots : []);
		return { ...place, tone, machine: { off, open: open.has(i) } };
	});
	return { bays, gates };
}
/** What kind of a sight a bay is. */
export function stateOf({ machine }: Bay): State {
	if (!machine) return "empty";
	if (!machine.off.size) return "whole";
	return machine.off.size === slots.length ? "bare" : "worked";
}
