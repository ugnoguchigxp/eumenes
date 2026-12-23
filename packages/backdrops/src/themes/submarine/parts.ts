import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { boneShapeNames, growthShapeNames } from "./growth/kinds";
import { finerShapeNames } from "./shapes";
import type { Rgb } from "./optics/kinds";

/**
 * The few unit shapes every sight is put together from. Each stands on y = 0 unless noted:
 * box 1 × 1 × 1; cylinder of diameter 1 and height 1; ball of diameter 1 centred on the origin;
 * dome, half a ball of diameter 1 (0.5 high); cone of diameter 1 and height 1; hull, a ship's
 * hull 1 long (bow at +x), 1 wide and 1 deep (keel at 0, deck at 1), and its stern and bow
 * halves (hullAft, hullFore) each stretched to that size and closed flat where it is cut; disc,
 * a lens 1 across and 1 thick, centred. The finer shapes of the reef and the ruins are in shapes.ts;
 * what was modelled fills the same box as it stands (growth/sizes.ts).
 */
export const shapeNames = [
	"box",
	"cylinder",
	"ball",
	"dome",
	"cone",
	"hull",
	"hullAft",
	"hullFore",
	"disc",
	...finerShapeNames,
	...growthShapeNames,
	...boneShapeNames,
] as const;
export type ShapeName = (typeof shapeNames)[number];

/** The hull's half width at `t` along it (stern 0, bow 1), as a share of its beam. */
export const hullWidth = (t: number) =>
	t > 0.45
		? 0.5 * Math.sqrt(Math.max(0, 1 - ((t - 0.45) / 0.55) ** 2))
		: 0.5 * (0.8 + 0.2 * (t / 0.45));
/** How far the hull reaches down from its deck at `t`, as a share of its depth. */
export const hullDepth = (t: number) => 0.92 * (1 - 0.4 * ((t - 0.5) * 2) ** 4);
/**
 * The hull's half width at `t` along it and `height` up it (keel 0, deck 1), as a share of its
 * beam: the sides come in toward the keel.
 */
export function hullHalfAt(t: number, height: number) {
	const c = Math.min(1, Math.max(0, (1 - height) / hullDepth(t)) ** (1 / 0.7));
	return hullWidth(t) * Math.sqrt(1 - c * c);
}

/** How a part glows: an even lamp, lit windows, carvings, seams of light, or molten rock. */
export const Glow = {
	lamp: 0,
	windows: 1,
	carvings: 2,
	seams: 3,
	lava: 4,
	/** A round hall lit from within, its ribs dark, brightest low down. */
	lantern: 5,
} as const;

export type Part = {
	shape: ShapeName;
	/** Column-major 4 × 4, as three.js keeps it. */
	matrix: number[];
	colour: Rgb;
	/** 0 none to 1; what colour; which pattern; the phase of its slow pulse. */
	glow: number;
	emit: Rgb;
	pattern: number;
	pulse: number;
	/** How far it sways in the current: at its foot, and more toward its top. */
	sway: number;
	swayTop: number;
	/** Seen through: the glass of a dome. */
	glass: boolean;
	/**
	 * How worn it is: 0 not at all; above 0 up to 1, how rusted its steel (streaks, scale and
	 * plate seams); above 1 up to 2, how rotted its wood (1 plus how far).
	 */
	wear: number;
	/** How thickly its surface is grown over, 0 to 1, and with what (`Skin` in ./growth/kinds.ts). */
	crust: number;
	skin: number;
};

export type Options = {
	turn?: readonly [number, number, number];
	colour?: Rgb;
	glow?: number;
	emit?: Rgb;
	pattern?: number;
	pulse?: number;
	sway?: number;
	swayTop?: number;
	glass?: boolean;
	/** How rusted its steel is, 0 to 1. */
	rust?: number;
	/** How rotted its wood is, 0 to 1. */
	rot?: number;
	crust?: number;
	skin?: number;
	/** For a rod: a round cylinder, or a plain six-sided stick where there are very many. */
	shape?: "cylinder" | "stick";
};

const zero: Rgb = [0, 0, 0];
const wearOf = (options: Options) =>
	options.rot ? 1 + Math.min(1, options.rot) : Math.min(1, options.rust ?? 0);

/** Writes parts in a frame of its own: a ship's parts in the ship's frame, which may lie tilted. */
export class Parts {
	readonly list: Part[] = [];
	private frame = new Matrix4();
	private readonly stack: Matrix4[] = [];
	private readonly m = new Matrix4();
	private readonly q = new Quaternion();
	private readonly e = new Euler(0, 0, 0, "YXZ");
	private readonly p = new Vector3();
	private readonly s = new Vector3();

	/** A transform: move to `at`, then turn by yaw, pitch and roll (in that order). */
	private compose(
		at: readonly number[],
		turn: readonly number[],
		size: readonly number[],
	) {
		this.e.set(turn[1] ?? 0, turn[0] ?? 0, turn[2] ?? 0, "YXZ");
		this.q.setFromEuler(this.e);
		this.p.set(at[0]!, at[1]!, at[2]!);
		this.s.set(size[0]!, size[1]!, size[2]!);
		return this.m.compose(this.p, this.q, this.s);
	}

	/** Runs `draw` in a frame moved to `at` and turned by `turn`, inside the present one. */
	within(
		at: readonly [number, number, number],
		turn: readonly [number, number, number],
		draw: () => void,
	) {
		this.stack.push(this.frame.clone());
		this.frame = this.frame.clone().multiply(this.compose(at, turn, [1, 1, 1]));
		try {
			draw();
		} finally {
			this.frame = this.stack.pop()!;
		}
	}

	/**
	 * Runs `draw` at `at` of the present frame, standing upright: turned only about the vertical,
	 * as growth stands on a wreck that lies tilted.
	 */
	upright(at: readonly [number, number, number], draw: () => void) {
		const p = new Vector3(...at).applyMatrix4(this.frame);
		const x = new Vector3(1, 0, 0).transformDirection(this.frame);
		this.stack.push(this.frame);
		this.frame = this.compose(
			[p.x, p.y, p.z],
			[Math.atan2(-x.z, x.x), 0, 0],
			[1, 1, 1],
		).clone();
		try {
			draw();
		} finally {
			this.frame = this.stack.pop()!;
		}
	}

	/** Where a point of the present frame lies in the world. */
	world(at: readonly [number, number, number]): [number, number, number] {
		const v = new Vector3(...at).applyMatrix4(this.frame);
		return [v.x, v.y, v.z];
	}

	put(
		shape: ShapeName,
		at: readonly [number, number, number],
		size: readonly [number, number, number],
		options: Options = {},
	) {
		const local = this.compose(at, options.turn ?? [0, 0, 0], size);
		const matrix = this.frame.clone().multiply(local);
		const glow = Math.min(1, options.glow ?? 0);
		this.list.push({
			shape,
			matrix: matrix.elements.slice(),
			colour: options.colour ?? [0.5, 0.5, 0.5],
			glow,
			emit: glow ? (options.emit ?? [1, 0.9, 0.7]) : zero,
			pattern: options.pattern ?? Glow.lamp,
			pulse: options.pulse ?? -1,
			sway: options.sway ?? 0,
			swayTop: options.swayTop ?? 0,
			glass: options.glass ?? false,
			wear: wearOf(options),
			crust: options.crust ?? 0,
			skin: options.skin ?? 0,
		});
	}

	/** A cylinder from `a` to `b` (both in the present frame), `width` across. */
	rod(
		a: readonly [number, number, number],
		b: readonly [number, number, number],
		width: number,
		options: Options = {},
	) {
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const dz = b[2] - a[2];
		const length = Math.hypot(dx, dy, dz);
		if (length < 1e-4) return;
		const up = new Vector3(0, 1, 0);
		const dir = new Vector3(dx, dy, dz).divideScalar(length);
		const q = new Quaternion().setFromUnitVectors(up, dir);
		const local = new Matrix4().compose(
			new Vector3(...a),
			q,
			new Vector3(width, length, width),
		);
		const matrix = this.frame.clone().multiply(local);
		this.list.push({
			shape: options.shape ?? "cylinder",
			matrix: matrix.elements.slice(),
			colour: options.colour ?? [0.5, 0.5, 0.5],
			glow: Math.min(1, options.glow ?? 0),
			emit: options.glow ? (options.emit ?? [1, 0.9, 0.7]) : zero,
			pattern: options.pattern ?? Glow.lamp,
			pulse: options.pulse ?? -1,
			sway: options.sway ?? 0,
			swayTop: options.swayTop ?? 0,
			glass: options.glass ?? false,
			wear: wearOf(options),
			crust: options.crust ?? 0,
			skin: options.skin ?? 0,
		});
	}
}

/** A colour varied a little, so no two stones or plates are quite alike. */
export function vary(colour: Rgb, next: () => number, amount = 0.08): Rgb {
	const k = 1 + (next() * 2 - 1) * amount;
	return colour.map(
		(c) => c * k * (1 + (next() * 2 - 1) * amount * 0.4),
	) as Rgb;
}
