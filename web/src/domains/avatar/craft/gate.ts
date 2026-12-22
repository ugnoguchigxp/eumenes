import { SphereGeometry, TorusGeometry } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import { aroundZ, full, plate } from "./parts";

/**
 * A gate at the edge of a system: an opening a small ship flies through, framed by arcs and
 * nodes, by curved blades, by a polygon of trusses, by rings nested at slants to each other, by an
 * outer halo held on spokes, or by arms spiralling out, with a ring of light round its inner edge.
 * It lies across the way of flight; nothing comes into its opening.
 */
export function gate(kit: Kit, roll: Dice) {
	const style = roll.pick([
		"segments",
		"blades",
		"frame",
		"rings",
		"halo",
		"spiral",
	] as const);
	const inner = roll.between(0.62, 0.7);
	kit.add(new TorusGeometry(inner, 0.012, 8, 160), "glow", {});
	kit.add(new TorusGeometry(inner + 0.05, 0.035, 4, 160), "plate", {}, [80, 1]);
	const turn = roll() * full;
	if (style === "segments") {
		const count = roll.whole(6, 12);
		const share = roll.between(0.6, 0.85);
		const thick = roll.between(0.07, 0.11);
		const middle = (1 + inner + 0.1) / 2;
		for (let k = 0; k < count; k++) {
			const a = turn + (k / count) * full;
			kit.add(
				new TorusGeometry(middle, thick, 4, 24, (full / count) * share),
				"hull",
				{
					turn: [0, 0, a],
				},
			);
			const node = a + (full / count) * (share + (1 - share) / 2);
			kit.add(box(0.1, 0.1, 0.22), k % 2 ? "accent" : "dark", {
				at: aroundZ(node, [middle, 0, 0]),
				turn: [0, 0, node],
			});
			kit.add(box(0.02, 0.02, 0.02), "glow", {
				at: aroundZ(node, [middle + 0.06, 0, -0.1]),
			});
		}
	} else if (style === "blades") {
		const count = roll.whole(3, 6);
		const sweep = (full / count) * roll.between(0.75, 0.95);
		const thick = roll.between(0.08, 0.14);
		const outline: [number, number][] = [];
		const steps = 24;
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			const a = t * sweep;
			const r = 1 - 0.12 * t * t;
			outline.push([Math.cos(a) * r, Math.sin(a) * r]);
		}
		for (let i = steps; i >= 0; i--) {
			const t = i / steps;
			const a = t * sweep;
			// The inner edge widens towards the tip but stays inside the outer one (0.88 there).
			const r = inner + 0.08 + (0.84 - inner - 0.08) * t * t;
			outline.push([Math.cos(a) * r, Math.sin(a) * r]);
		}
		for (let k = 0; k < count; k++) {
			const a = turn + (k / count) * full;
			const blade = plate(outline, thick).rotateX(-Math.PI / 2);
			kit.add(blade, "hull", { turn: [0, 0, a] });
			kit.add(box(0.05, 0.05, thick * 1.2), "accent", {
				at: aroundZ(a, [inner + 0.12, 0, 0]),
				turn: [0, 0, a],
			});
			kit.add(box(0.02, 0.02, 0.02), "glow", {
				at: aroundZ(a + sweep * 0.5, [0.95, 0, -thick * 0.6]),
			});
		}
	} else if (style === "rings") {
		// Two to four rings of falling thickness, each leaned a little its own way.
		const count = roll.whole(2, 4);
		for (let k = 0; k < count; k++) {
			const radius =
				inner + 0.12 + (k / Math.max(1, count - 1)) * (0.92 - inner - 0.12);
			const lean = k === 0 ? 0 : roll.between(-0.3, 0.3);
			const twist = roll() * full;
			kit.add(
				new TorusGeometry(radius, roll.between(0.025, 0.06), 8, 128),
				k % 2 ? "plate" : "hull",
				{
					turn: [lean, 0, twist],
				},
				[60, 1],
			);
			const nodes = roll.whole(3, 6);
			for (let j = 0; j < nodes; j++) {
				// On the ring as it is leaned: tipped about X first, then turned about Z.
				const b = (j / nodes) * full;
				const tipped: [number, number, number] = [
					radius * Math.cos(b),
					radius * Math.sin(b) * Math.cos(lean),
					radius * Math.sin(b) * Math.sin(lean),
				];
				kit.add(new SphereGeometry(0.035, 12, 8), "accent", {
					at: aroundZ(twist, tipped),
				});
			}
		}
	} else if (style === "halo") {
		const spokes = roll.whole(4, 12);
		const thick = roll.between(0.03, 0.06);
		kit.add(new TorusGeometry(1 - thick, thick, 8, 160), "hull", {}, [80, 1]);
		for (let k = 0; k < spokes; k++) {
			const a = turn + (k / spokes) * full;
			const long = 1 - thick * 2 - inner - 0.08;
			kit.add(box(long, 0.025, 0.04), "plate", {
				at: aroundZ(a, [inner + 0.08 + long / 2, 0, 0]),
				turn: [0, 0, a],
			});
			kit.add(box(0.05, 0.05, 0.12), k % 2 ? "accent" : "dark", {
				at: aroundZ(a, [1 - thick, 0, 0]),
				turn: [0, 0, a],
			});
			kit.add(box(0.02, 0.02, 0.02), "glow", {
				at: aroundZ(a, [1 - thick, 0, -0.07]),
			});
		}
	} else if (style === "spiral") {
		const arms = roll.whole(3, 8);
		const sweep = roll.between(0.6, 1.4);
		const wide = roll.between(0.07, 0.13);
		const thick = roll.between(0.05, 0.1);
		const steps = 20;
		for (let k = 0; k < arms; k++) {
			const a = turn + (k / arms) * full;
			const outline: [number, number][] = [];
			for (let i = 0; i <= steps; i++) {
				const t = i / steps;
				const r = inner + 0.08 + t * (0.98 - inner - 0.08);
				const b = a + t * sweep;
				outline.push([Math.cos(b) * r, Math.sin(b) * r]);
			}
			for (let i = steps; i >= 0; i--) {
				const t = i / steps;
				const r = inner + 0.08 + t * (0.98 - inner - 0.08);
				const b = a + t * sweep + (wide * (1 - 0.6 * t)) / r;
				outline.push([Math.cos(b) * r, Math.sin(b) * r]);
			}
			kit.add(plate(outline, thick).rotateX(-Math.PI / 2), "hull", {});
			kit.add(box(0.02, 0.02, 0.02), "glow", {
				at: aroundZ(a + sweep, [0.98, 0, -thick * 0.6]),
			});
		}
	} else {
		const corners = roll.whole(4, 8);
		const reach = roll.between(0.9, 0.95);
		const deep = roll.between(0.16, 0.24);
		for (let k = 0; k < corners; k++) {
			const a = turn + (k / corners) * full;
			const b = turn + ((k + 1) / corners) * full;
			const one = aroundZ(a, [reach, 0, 0]);
			const two = aroundZ(b, [reach, 0, 0]);
			kit.add(tube(0.065, 0.065, deep, 12), "plate", { at: one });
			kit.add(box(0.03, 0.03, 0.03), "glow", {
				at: [one[0], one[1], -deep / 2 - 0.015],
			});
			const length = Math.hypot(two[0] - one[0], two[1] - one[1]);
			const angle = Math.atan2(two[1] - one[1], two[0] - one[0]);
			for (const face of [-1, 1])
				kit.add(box(length, 0.05, 0.03), "hull", {
					at: [
						(one[0] + two[0]) / 2,
						(one[1] + two[1]) / 2,
						face * deep * 0.35,
					],
					turn: [0, 0, angle],
				});
			kit.add(box(length * 0.8, 0.012, deep * 0.7), "dark", {
				at: [(one[0] + two[0]) / 2, (one[1] + two[1]) / 2, 0],
				turn: [0, 0, angle],
			});
			// A strut from each corner in to the ring.
			const strut = reach - inner - 0.08;
			kit.add(box(strut, 0.025, 0.025), "dark", {
				at: aroundZ(a, [inner + 0.08 + strut / 2, 0, 0]),
				turn: [0, 0, a],
			});
		}
	}
	return style;
}
