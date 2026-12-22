import { Glow } from "./parts";
import { spindleRadius } from "./shapes";
import { heightAt } from "./ground";
import type { Rgb } from "./optics/kinds";
import {
	teal,
	between,
	dwell,
	fromWay,
	lowOver,
	overgrow,
	type Point,
	type Context,
} from "./sight-kit";

/**
 * A ship from somewhere else, long sunk: a saucer crashed edge-first into the floor or a long
 * shell ploughed into it, silted and grown over. Its seams keep only a faint light and only a
 * few of its lamps still glow; the rest are dark.
 */
export function alien(c: Context) {
	const { out, next, floor, build } = c;
	const y = floor(0, 0);
	const kit = alienKit(c);
	if (c.sight.variant === 0) saucer(c, kit);
	else shell(c, kit);
	// Plates torn off along the furrow behind it.
	for (let k = 0; k < 16; k++) {
		const x = -between(next, 10, 60);
		const z = (next() - 0.5) * 10;
		out.put(
			"box",
			[x, floor(x, z) + 0.2, z],
			[between(next, 1, 3.5), 0.2, between(next, 0.8, 2.5)],
			{
				turn: [next() * 6, next() - 0.5, next() - 0.5],
				colour: kit.hull,
			},
		);
	}
	build.lamps.push({ at: c.world(0, y + 6, 0), colour: teal, reach: 26 });
	// Lanternfish wheel about the lamp still lit that is nearest the boat's way; rattails rest
	// by the hull.
	const way = -c.sight.side;
	const boat = c.world(0, y, way * c.sight.distance);
	const lit = build.parts
		.filter((part) => part.glow > 0.5)
		.map((part): Point => [
			part.matrix[12]!,
			part.matrix[13]!,
			part.matrix[14]!,
		])
		.sort(
			(a, b) =>
				Math.hypot(a[0] - boat[0], a[2] - boat[2]) -
				Math.hypot(b[0] - boat[0], b[2] - boat[2]),
		)[0];
	// Over that lamp, but drawn in toward the way where it lies too far off to be picked out.
	const about = lit
		? ([lit[0], lit[1] + 1.5, lit[2]] as Point)
		: c.world(0, y + 5, way * 12);
	const [ax, az] = c.sight.axis;
	/** Metres it lies from the boat's way. */
	const off = -way * ((about[2] - boat[2]) * ax - (about[0] - boat[0]) * az);
	const drawn = Math.max(0, off - 13) * way;
	const at: Point = [about[0] - az * drawn, about[1], about[2] + ax * drawn];
	// Never down in the floor where it has been drawn to.
	const [cx, cz] = c.sight.centre;
	const along = (at[0] - cx) * ax + (at[2] - cz) * az;
	const across = (at[2] - cz) * ax - (at[0] - cx) * az;
	at[1] = Math.max(
		at[1],
		c.world(along, floor(along, across), across)[1] + 2.5,
	);
	build.haunts.push({
		at,
		radius: 6,
		count: 70,
		fish: "lantern",
		mood: "ball",
	});
	dwell(c, lowOver(c, 4, fromWay(c, 8), 4), 5, 8, "rattail", "hover");
}

/** What both of the alien ships are made of: their metals, the faint seams and the lamps. */
function alienKit(c: Context) {
	const { out, next } = c;
	const glow = {
		glow: 0.3,
		emit: teal,
		pattern: Glow.seams,
		pulse: next() * 6.3,
	};
	// Its metal under a skin of silt.
	const hull: Rgb = [0.4, 0.4, 0.38];
	const silt: Rgb = [0.34, 0.31, 0.26];
	const dark: Rgb = [0.1, 0.1, 0.11];
	const trim: Rgb = [0.3, 0.31, 0.31];
	/** A lamp on the hull: about a third still glow, the rest are dark glass. */
	const lamp = (at: Point, size: Point, pulse: number) => {
		const alive = next() < 0.3;
		out.put("ball", at, size, {
			colour: alive ? teal : [0.2, 0.24, 0.25],
			...(alive ? { glow: 0.7, emit: teal, pattern: Glow.lamp, pulse } : {}),
		});
	};
	return { glow, hull, silt, dark, trim, lamp };
}
type AlienKit = ReturnType<typeof alienKit>;

/** A saucer crashed edge-first into the floor. */
function saucer(c: Context, kit: AlienKit) {
	const { out, next, floor } = c;
	const { glow, hull, silt, dark, trim, lamp } = kit;
	const y = floor(0, 0);
	const d = between(next, 30, 38);
	const yaw = next() * 6;
	const tilt = between(next, 0.32, 0.45);
	// The saucer's hull is d across and h high; heights on it are shares of h.
	const h = d * 0.2;
	out.within(
		[0, y + d * 0.03, 0],
		[yaw, tilt, between(next, -0.12, 0.12)],
		() => {
			out.put("saucer", [0, 0, 0], [d, h, d], { colour: hull, ...glow });
			// A band of darker metal round its sharp rim.
			out.put("ring", [0, 0, 0], [d * 1.01, h, d * 1.01], {
				colour: trim,
			});
			// The canopy over its middle: a ring for its seat, the ribs of its frame, and the
			// glass between them broken open over a dark hole.
			const seat = h * 0.44;
			const canopy = d * 0.17;
			out.put("ring", [0, seat, 0], [canopy * 2.15, h, canopy * 2.15], {
				colour: trim,
			});
			out.put(
				"cylinder",
				[0, seat - 0.05, 0],
				[canopy * 1.7, 0.2, canopy * 1.7],
				{
					colour: dark,
				},
			);
			out.put("dome", [0, seat, 0], [canopy * 2, canopy * 0.9, canopy * 2], {
				colour: [0.5, 0.58, 0.62],
				glass: true,
			});
			const ribs = 6;
			for (let k = 0; k < ribs; k++) {
				// Two of the ribs snapped off short.
				const whole = k % 3 !== 1;
				const a = (k / ribs) * Math.PI * 2;
				let last: Point = [Math.cos(a) * canopy, seat, Math.sin(a) * canopy];
				for (let i = 1; i <= (whole ? 4 : 2); i++) {
					const w = (i / 4) * (Math.PI / 2);
					const r = Math.cos(w) * canopy;
					const q: Point = [
						Math.cos(a) * r,
						seat + Math.sin(w) * canopy * 0.45,
						Math.sin(a) * r,
					];
					out.rod(last, q, 0.28, { colour: trim });
					last = q;
				}
			}
			// Ridges run out over the upper deck from the canopy to the step.
			for (let k = 0; k < 12; k++) {
				const a = (k / 12) * Math.PI * 2 + Math.PI / 12;
				const r = d * 0.27;
				out.put(
					"box",
					[Math.cos(a) * r, h * 0.29 - 0.1, Math.sin(a) * r],
					[d * 0.12, 0.45, 0.45],
					{ turn: [-a, 0, -0.17], colour: trim },
				);
			}
			// Lamps in the groove under the rim.
			const lights = 20;
			for (let k = 0; k < lights; k++) {
				const a = (k / lights) * Math.PI * 2;
				lamp(
					[Math.cos(a) * d * 0.455, -h * 0.11, Math.sin(a) * d * 0.455],
					[0.8, 0.45, 0.8],
					k * 1.3,
				);
			}
			// The drive under its belly: a dark ring round a housing that still glows faintly.
			out.put("ring", [0, -h * 0.25, 0], [d * 0.4, h * 1.2, d * 0.4], {
				colour: dark,
				glow: 0.22,
				emit: teal,
				pattern: Glow.lamp,
				pulse: next() * 6.3,
			});
			out.put("disc", [0, -h * 0.39, 0], [d * 0.12, h * 0.06, d * 0.12], {
				colour: dark,
				glow: 0.3,
				emit: teal,
				pattern: Glow.lamp,
				pulse: next() * 6.3,
			});
			// Three landing legs: struts to a knee, a foot pad; one buckled and its foot gone.
			for (let k = 0; k < 3; k++) {
				const a = (k / 3) * Math.PI * 2 + 0.4;
				const c = Math.cos(a);
				const s = Math.sin(a);
				const root: Point = [c * d * 0.3, -h * 0.2, s * d * 0.3];
				const knee: Point = [c * d * 0.34, -h * 0.55, s * d * 0.34];
				out.put(
					"cylinder",
					[root[0], root[1] - 0.6, root[2]],
					[2.4, 1.2, 2.4],
					{
						colour: trim,
					},
				);
				if (k === 2) {
					out.rod(root, [knee[0] + 1.8, knee[1] + 0.6, knee[2] - 1.2], 0.8, {
						colour: hull,
					});
					continue;
				}
				const foot: Point = [c * d * 0.37, -h * 0.66, s * d * 0.37];
				out.rod(root, knee, 0.9, { colour: hull });
				out.rod(knee, foot, 0.7, { colour: hull });
				out.put("disc", foot, [2.6, 0.6, 2.6], { colour: trim });
			}
			// Where it struck: a dark tear in the rim and its plates crumpled up round it, just
			// where the tilted rim goes into the floor, so the tear shows above it.
			const struck = 0.18;
			out.put(
				"box",
				[Math.cos(struck) * d * 0.44, -h * 0.05, Math.sin(struck) * d * 0.44],
				[d * 0.22, h * 0.4, d * 0.12],
				{ turn: [-struck - Math.PI / 2, 0, 0.1], colour: dark },
			);
			for (let k = 0; k < 6; k++) {
				const a = struck + (k - 2.5) * 0.09;
				out.put(
					"box",
					[
						Math.cos(a) * d * 0.47,
						h * between(next, -0.05, 0.12),
						Math.sin(a) * d * 0.47,
					],
					[between(next, 2, 4), 0.25, between(next, 1.2, 2.4)],
					{
						turn: [
							-a + (next() - 0.5) * 0.8,
							(next() - 0.5) * 1.2,
							(next() - 0.5) * 1.2,
						],
						colour: hull,
					},
				);
			}
			// Growth on the upper deck between the canopy and the rim, standing upright.
			for (let k = 0; k < 8; k++) {
				const a = next() * Math.PI * 2;
				const r = between(next, 0.21, 0.32);
				const up = h * (0.235 + ((0.33 - r) * 0.11) / 0.13);
				const at: Point = [Math.cos(a) * r * d, up, Math.sin(a) * r * d];
				// None on the low side, where the deck has gone under the silt.
				const w = out.world(at);
				if (
					w[1] <
					c.sight.ground.base + heightAt(c.sight.ground, w[0], w[2]) + 0.1
				)
					continue;
				out.upright(at, () => overgrow(c, 0, 0, 0, 0, 1));
			}
		},
	);
	// Glass from the canopy, scattered round it.
	for (let k = 0; k < 10; k++) {
		const x = between(next, -d * 0.7, d * 0.7);
		const z = between(next, -d * 0.7, d * 0.7);
		out.put(
			"box",
			[x, floor(x, z) + 0.05, z],
			[between(next, 0.8, 2), 0.1, between(next, 0.6, 1.6)],
			{
				turn: [next() * 6, (next() - 0.5) * 0.6, (next() - 0.5) * 0.6],
				colour: [0.5, 0.6, 0.64],
				glass: true,
			},
		);
	}
	// Silt heaped against the low side, and growth on the hull.
	for (let k = 0; k < 6; k++) {
		const a = yaw - Math.PI / 2 + (k - 2.5) * 0.25;
		const x = Math.cos(a) * d * 0.45;
		const z = -Math.sin(a) * d * 0.45;
		const s = between(next, 2, 3.5);
		out.put("dome", [x, floor(x, z) - 0.3, z], [s * 1.8, s * 0.35, s], {
			turn: [a, 0, 0],
			colour: silt,
		});
	}
}

/** A long shell ploughed into the floor. */
function shell(c: Context, kit: AlienKit) {
	const { out, next, floor } = c;
	const { glow, hull, silt, dark, trim, lamp } = kit;
	const y = floor(0, 0);
	const length = between(next, 40, 50);
	const high = length * 0.2;
	const wide = length * 0.28;
	/** The hull's half height and half width at `x` along it. */
	const girth = (x: number) => {
		const r = spindleRadius(Math.min(1, Math.max(0, x / length + 0.5)));
		return [high * r, wide * r] as const;
	};
	// The hull lies along x, its nose to +x.
	const along = [0, 0, -Math.PI / 2] as const;
	out.within(
		[0, y + 2, 0],
		[
			between(next, -0.1, 0.1),
			between(next, -0.12, -0.05),
			between(next, -0.25, 0.25),
		],
		() => {
			out.put("spindle", [0, 0, 0], [high, length, wide], {
				turn: along,
				colour: hull,
				...glow,
			});
			// Bands of darker metal round it; one torn away.
			for (let k = 0; k < 6; k++) {
				if (k === 3) continue;
				const x = length * (-0.38 + k * 0.12);
				const [hh, hw] = girth(x);
				out.put("ring", [x, 0, 0], [hh * 2.08, 10, hw * 2.08], {
					turn: along,
					colour: trim,
				});
			}
			// A long canopy over the fore part, its glass over a dark inside.
			const cx = length * 0.16;
			const [ch] = girth(cx);
			out.put(
				"ball",
				[cx, ch * 0.78, 0],
				[length * 0.24, high * 0.3, wide * 0.3],
				{
					colour: dark,
				},
			);
			out.put(
				"ball",
				[cx, ch * 0.82, 0],
				[length * 0.26, high * 0.34, wide * 0.33],
				{
					colour: [0.5, 0.58, 0.62],
					glass: true,
				},
			);
			// A ridge along its back to the stern, following the hull down.
			for (let k = 0; k < 5; k++) {
				const x = length * (-0.36 + k * 0.09);
				const [bh] = girth(x);
				out.put("box", [x, bh * 0.94, 0], [length * 0.095, 1.4, 0.9], {
					colour: trim,
				});
			}
			// Swept wings from its flanks, each with a pod at its tip; one broken off short.
			for (const side of [-1, 1]) {
				const [, rw] = girth(-length * 0.08);
				const root: Point = [-length * 0.06, -0.5, side * rw * 0.85];
				const span = side > 0 ? 11 : 5;
				const tip: Point = [
					root[0] - span * 0.9,
					root[1] - span * 0.15,
					side * (rw * 0.85 + span),
				];
				const dx = tip[0] - root[0];
				const dz = tip[2] - root[2];
				out.put(
					"box",
					[
						(root[0] + tip[0]) / 2,
						(root[1] + tip[1]) / 2,
						(root[2] + tip[2]) / 2,
					],
					[Math.hypot(dx, dz), 0.6, 5],
					{
						turn: [Math.atan2(-dz, dx), 0, -0.12 * side],
						colour: hull,
						...glow,
						glow: 0.2,
					},
				);
				if (side < 0) continue;
				out.put("spindle", [tip[0], tip[1] + 0.3, tip[2]], [1.8, 8, 1.8], {
					turn: along,
					colour: trim,
				});
				lamp([tip[0] + 4, tip[1] + 0.3, tip[2]], [0.7, 0.7, 0.7], 2);
			}
			// A row of lamps along each flank.
			for (let k = 0; k < 9; k++) {
				const x = length * (0.3 - k * 0.07);
				const [lh, lw] = girth(x);
				for (const side of [-1, 1])
					lamp([x, lh * 0.25, side * lw * 0.96], [0.8, 0.5, 0.4], k * 0.7);
			}
			// Three engines at the stern, cold: dark bells in rimmed housings.
			const stern = -length * 0.5;
			for (const [ey, ez] of [
				[0, 0],
				[-high * 0.18, -wide * 0.2],
				[-high * 0.18, wide * 0.2],
			] as const) {
				const big = ez === 0 ? 1.3 : 1;
				out.put("cylinder", [stern + 1, ey, ez], [4 * big, 3, 4 * big], {
					turn: [0, 0, Math.PI / 2],
					colour: [0.26, 0.27, 0.28],
				});
				out.put("cone", [stern - 2.8, ey, ez], [3.6 * big, 3.2, 3.6 * big], {
					turn: along,
					colour: dark,
				});
				out.put("ring", [stern - 2.8, ey, ez], [3.8 * big, 8, 3.8 * big], {
					turn: along,
					colour: trim,
				});
			}
			// Growth along its back, standing upright.
			for (let k = 0; k < 8; k++) {
				const x = between(next, -length * 0.36, length * 0.3);
				const [hh, hw] = girth(x);
				const z = between(next, -0.45, 0.45) * hw;
				out.upright([x, hh * Math.sqrt(1 - (z / hw) ** 2), z], () =>
					overgrow(c, 0, 0, 0, 0, 1),
				);
			}
		},
	);
	for (let k = 0; k < 5; k++) {
		const x = (k - 2) * length * 0.18;
		const z = length * 0.17 * (k % 2 ? 1 : -1);
		const s = between(next, 2.5, 4);
		out.put("dome", [x, floor(x, z) - 0.3, z], [s * 1.8, s * 0.35, s], {
			turn: [next() * 6, 0, 0],
			colour: silt,
		});
	}
	// The broken wing, lying in the silt beside it.
	const wx = -length * 0.15;
	const wz = -length * 0.24;
	out.put("box", [wx, floor(wx, wz) + 0.1, wz], [6, 0.6, 4.5], {
		turn: [next() * 6, 0.25, 0.1],
		colour: hull,
	});
}
