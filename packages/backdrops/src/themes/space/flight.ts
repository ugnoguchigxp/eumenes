import type { SpaceFrame } from "./voyage";

export type FlightFrame = {
	clip: "motion_cockpit_cruise" | "motion_cockpit_voyage";
	time: number;
	clock: number;
	tunnel: number;
};

type Phase = "coast" | "charge" | "tunnel" | "arrive";

/** The maid and the hardware use the same authored seconds. In the 30 s take
 * the hood sequence starts at 14, the lever moves at 17, the tunnel is 18–22,
 * and the breath and glance fill the last eight seconds. */
export function flightFrame(
	frame: Pick<SpaceFrame, "jumps" | "moving" | "clock" | "through" | "tunnel">,
	phase: Phase,
	since: number,
	left: number,
	jump: { charge: number; arrive: number },
): FlightFrame {
	const { clock, tunnel } = frame;
	const take = (time: number): FlightFrame => ({
		clip: "motion_cockpit_voyage",
		time,
		clock,
		tunnel,
	});
	const cruise = (time: number): FlightFrame => ({
		clip: "motion_cockpit_cruise",
		time,
		clock,
		tunnel,
	});
	if (!frame.moving) return cruise(0);
	if (phase === "charge") return take(18 - jump.charge + since);
	if (phase === "tunnel") return take(18 + (4 * since) / frame.through);
	if (phase === "arrive") return take(22 + since);
	const approach = 4 - jump.charge;
	if (left <= approach) return take(18 - jump.charge - left);
	const resume = frame.jumps ? 8 - jump.arrive : 0;
	if (since < resume) return take(30 - resume + since);
	// Fit complete panel/helm cycles in the available cruise so the hands
	// are back on the controls before the hood moves, even on short trips.
	const duration = since + left - approach - resume;
	const cycles = Math.max(1, Math.round(duration / 18));
	return cruise(((((since - resume) * cycles) / duration) % 1) * 18);
}
