import { createSubmarine } from "../src/themes/submarine";
import { createJourney } from "../src/themes/submarine/journey";
import { shoalsMet } from "../src/themes/submarine/shoal/plan";

/** The voyage that every picture here is of. */
const seed = 7;
/** As often as the page that shows the theme draws it. */
const frame = 1000 / 24;
const host = document.createElement("main");
host.style.cssText = "position:fixed;inset:0;overflow:hidden";
document.body.style.margin = "0";
document.body.append(host);

let sea: ReturnType<typeof createSubmarine> | undefined;
let last = 0;
const loop = (now: number) => {
	requestAnimationFrame(loop);
	// (A display's own beat is never quite even.)
	if (now - last < frame - 2) return;
	last = now;
	sea?.render(now / 1000, false);
};
requestAnimationFrame(loop);

const page = {
	/** The voyage anew, from so many seconds into it and at a local hour of a day in July. */
	open(start: number, hour: number) {
		sea?.dispose();
		const now = new Date(2026, 6, 1, Math.floor(hour), (hour % 1) * 60);
		sea = createSubmarine(host, undefined, { seed, start, now: () => now });
		sea.resize();
	},
	/** Where it is: seconds, dive, stage and sight. */
	get place() {
		return sea?.place;
	},
	/** The first dives of the voyage: each one's sight, stages and meetings. */
	dives(count: number) {
		const journey = createJourney(seed);
		const dives = [];
		for (let t = 0; dives.length < count;) {
			const dive = journey.diveAt(t);
			dives.push({
				index: dive.index,
				kind: dive.sight.kind,
				/** The depth of its floor. */
				depth: dive.sight.floorDepth,
				round: [dive.round.from, dive.round.to] as [number, number],
				legs: Object.fromEntries(
					dive.legs.map((leg) => [
						leg.stage,
						[leg.start, leg.end] as [number, number],
					]),
				) as Record<string, [number, number]>,
				encounters: dive.encounters.map(({ kind, start, end }) => ({
					kind,
					start,
					end,
				})),
				/** When the craft is level with each shoal it meets, and whether it goes through. */
				shoals: shoalsMet(dive).map(({ level, through }) => ({
					level,
					through,
				})),
			});
			t = dive.end + 0.01;
		}
		return dives;
	},
};
declare global {
	interface Window {
		sea: typeof page;
	}
}
window.sea = page;
