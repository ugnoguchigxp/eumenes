import type { Air, Rgb } from "./air";

/**
 * How light scatters in a planet's air, after Hillaire, "A Scalable and Production Ready Sky and
 * Atmosphere Rendering Technique" (EGSR 2020): written from the paper's formulas. Two small tables
 * are worked out here once for an air; the sky itself is then summed along rays, for the picture on
 * the graphics card (./dome.ts) and for the light on the land here. Lengths are in kilometres.
 */
export const planet = {
	ground: 6360,
	top: 6460,
	/** What clean air scatters at sea level, and what the ozone takes at its thickest, by colour. */
	rayleigh: [5.802e-3, 13.558e-3, 33.1e-3] as const,
	rayleighHeight: 8,
	ozone: [0.65e-3, 1.881e-3, 0.085e-3] as const,
	ozoneAt: 25,
	ozoneHalf: 15,
	/** Half the width, as a sine, over which a lamp goes down behind the planet's edge: no hard edge to its shadow. */
	edge: 0.012,
};
/** The tables' sides: light let through to the top of the air, and light scattered more than once. */
export const through = { width: 48, height: 24 };
export const many = { width: 24, height: 8, high: 60 };
/**
 * The second table's axis, from the lamp's sine: more of it round the edge of the planet's shadow,
 * where the light changes fastest.
 */
const manyAxis = { from: -0.25, bend: 0.15, share: 0.6 };
export const manyGlsl = /* glsl */ `mu < ${manyAxis.bend} ? ${manyAxis.share} * (mu - (${manyAxis.from})) / ${(manyAxis.bend - manyAxis.from).toFixed(2)} : ${manyAxis.share} + ${(1 - manyAxis.share).toFixed(2)} * (mu - ${manyAxis.bend}) / ${(1 - manyAxis.bend).toFixed(2)}`;

const { ground: RG, top: RT } = planet;
const [BR, BG, BB] = planet.rayleigh;
const [OR, OG, OB] = planet.ozone;
/** From the ground's level edge to the top of the air. */
const LONGEST = Math.sqrt(RT * RT - RG * RG);

/**
 * How finely the tables are summed, and how many times closer their places stand than the sides
 * above; the tests hold these against finer ones.
 */
export type Steps = {
	through: number;
	dirs: number;
	many: number;
	closer: number;
};
const usual: Steps = { through: 32, dirs: 5, many: 16, closer: 1 };

export type Model = ReturnType<typeof createModel>;

export function createModel(air: Air, steps: Steps = usual) {
	const scatters = air.mie * 1000;
	const takesR = scatters + air.mieAbsorb[0] * 1000;
	const takesG = scatters + air.mieAbsorb[1] * 1000;
	const takesB = scatters + air.mieAbsorb[2] * 1000;
	const hazeHigh = air.mieHeight / 1000;
	// What one point of a ray finds: the air's thickness there, the light let through to it, and the
	// light come there by more than one turn. Plain numbers, so nothing is made along the way.
	let clean = 0;
	let hazy = 0;
	let eR = 0;
	let eG = 0;
	let eB = 0;
	let tR = 0;
	let tG = 0;
	let tB = 0;
	let mR = 0;
	let mG = 0;
	let mB = 0;
	function at(high: number) {
		clean = Math.exp(-high / planet.rayleighHeight);
		hazy = Math.exp(-high / hazeHigh);
		const ozone =
			Math.max(0, 1 - Math.abs(high - planet.ozoneAt) / planet.ozoneHalf) *
			air.ozone;
		eR = BR * clean + takesR * hazy + OR * ozone;
		eG = BG * clean + takesG * hazy + OG * ozone;
		eB = BB * clean + takesB * hazy + OB * ozone;
	}
	const toTop = (r: number, mu: number) =>
		-r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));

	// How much light comes through from the top of the air, by height and slant (Bruneton's axes).
	const TW = (through.width - 1) * steps.closer + 1;
	const TH = (through.height - 1) * steps.closer + 1;
	const letThrough = new Float32Array(TW * TH * 4);
	for (let j = 0; j < TH; j++)
		for (let i = 0; i < TW; i++) {
			const rho = (LONGEST * j) / (TH - 1);
			const r = Math.sqrt(rho * rho + RG * RG);
			const least = RT - r;
			const far = least + ((rho + LONGEST - least) * i) / (TW - 1);
			const mu =
				far === 0
					? 1
					: Math.max(
							-1,
							Math.min(
								1,
								(LONGEST * LONGEST - rho * rho - far * far) / (2 * r * far),
							),
						);
			let a = 0;
			let b = 0;
			let c = 0;
			const dt = far / steps.through;
			for (let k = 0; k < steps.through; k++) {
				const t = dt * (k + 0.5);
				at(Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG);
				a += eR * dt;
				b += eG * dt;
				c += eB * dt;
			}
			const o = (j * TW + i) * 4;
			letThrough[o] = Math.exp(-a);
			letThrough[o + 1] = Math.exp(-b);
			letThrough[o + 2] = Math.exp(-c);
			letThrough[o + 3] = 1;
		}
	/** The far lamp's light that reaches the height r from the slant mu: tR, tG, tB. */
	function lamp(r: number, mu: number) {
		const low = -Math.sqrt(Math.max(0, 1 - (RG * RG) / (r * r)));
		const over = (mu - low + planet.edge) / (2 * planet.edge);
		if (over <= 0) {
			tR = tG = tB = 0;
			return;
		}
		const seen = over >= 1 ? 1 : over * over * (3 - 2 * over);
		const rho = Math.sqrt(Math.max(0, r * r - RG * RG));
		const least = RT - r;
		const x =
			Math.max(
				0,
				Math.min(1, (toTop(r, mu) - least) / (rho + LONGEST - least)),
			) *
			(TW - 1);
		const y = Math.max(0, Math.min(1, rho / LONGEST)) * (TH - 1);
		const i = Math.min(TW - 2, Math.floor(x));
		const j = Math.min(TH - 2, Math.floor(y));
		const fx = x - i;
		const fy = y - j;
		const o = (j * TW + i) * 4;
		const p = o + TW * 4;
		const a = (1 - fx) * (1 - fy) * seen;
		const b = fx * (1 - fy) * seen;
		const c = (1 - fx) * fy * seen;
		const d = fx * fy * seen;
		tR =
			letThrough[o]! * a +
			letThrough[o + 4]! * b +
			letThrough[p]! * c +
			letThrough[p + 4]! * d;
		tG =
			letThrough[o + 1]! * a +
			letThrough[o + 5]! * b +
			letThrough[p + 1]! * c +
			letThrough[p + 5]! * d;
		tB =
			letThrough[o + 2]! * a +
			letThrough[o + 6]! * b +
			letThrough[p + 2]! * c +
			letThrough[p + 6]! * d;
	}

	// The light that has been scattered more than once, as if evenly from all round (Hillaire's
	// sum), by height and the lamp's height. The rays are the same to the lamp's left and right,
	// so only one side is summed.
	const MW = (many.width - 1) * steps.closer + 1;
	const MH = (many.height - 1) * steps.closer + 1;
	const again = new Float32Array(MW * MH * 4);
	const dirs = steps.dirs;
	for (let j = 0; j < MH; j++)
		for (let i = 0; i < MW; i++) {
			const r = RG + many.high * (j / (MH - 1)) ** 2 + 0.001;
			const x = i / (MW - 1);
			const sunUp =
				x < manyAxis.share
					? manyAxis.from +
						((manyAxis.bend - manyAxis.from) * x) / manyAxis.share
					: manyAxis.bend +
						((1 - manyAxis.bend) * (x - manyAxis.share)) / (1 - manyAxis.share);
			const sunFlat = Math.sqrt(1 - sunUp * sunUp);
			let lR = 0;
			let lG = 0;
			let lB = 0;
			let fR = 0;
			let fG = 0;
			let fB = 0;
			for (let a = 0; a < 2 * dirs; a++) {
				const mu = 1 - (a + 0.5) / dirs;
				const flat = Math.sqrt(1 - mu * mu);
				const fall = r * r * (mu * mu - 1) + RG * RG;
				const down = mu < 0 && fall >= 0;
				const far = down ? -r * mu - Math.sqrt(fall) : toTop(r, mu);
				const dt = far / steps.many;
				for (let b = 0; b < dirs; b++) {
					const ahead = flat * Math.cos((Math.PI * (b + 0.5)) / dirs);
					let pR = 1;
					let pG = 1;
					let pB = 1;
					for (let k = 0; k < steps.many; k++) {
						const t = dt * (k + 0.5);
						const rp = Math.sqrt(r * r + t * t + 2 * r * mu * t);
						at(rp - RG);
						lamp(rp, (sunFlat * ahead * t + sunUp * (r + mu * t)) / rp);
						const sM = scatters * hazy;
						const qR = Math.exp(-eR * dt);
						const qG = Math.exp(-eG * dt);
						const qB = Math.exp(-eB * dt);
						const sR = ((pR * (1 - qR)) / eR) * (BR * clean + sM);
						const sG = ((pG * (1 - qG)) / eG) * (BG * clean + sM);
						const sB = ((pB * (1 - qB)) / eB) * (BB * clean + sM);
						lR += (sR * tR) / (4 * Math.PI);
						lG += (sG * tG) / (4 * Math.PI);
						lB += (sB * tB) / (4 * Math.PI);
						fR += sR;
						fG += sG;
						fB += sB;
						pR *= qR;
						pG *= qG;
						pB *= qB;
					}
					if (!down) continue;
					// The light off the land where the ray comes down.
					const over = (sunFlat * ahead * far + sunUp * (r + mu * far)) / RG;
					if (over <= 0) continue;
					lamp(RG, over);
					lR += (pR * tR * over * air.ground[0]) / Math.PI;
					lG += (pG * tG * over * air.ground[1]) / Math.PI;
					lB += (pB * tB * over * air.ground[2]) / Math.PI;
				}
			}
			const rays = 2 * dirs * dirs;
			const o = (j * MW + i) * 4;
			again[o] = lR / rays / (1 - fR / rays);
			again[o + 1] = lG / rays / (1 - fG / rays);
			again[o + 2] = lB / rays / (1 - fB / rays);
			again[o + 3] = 1;
		}
	function turnedOften(high: number, mu: number) {
		const x =
			Math.max(
				0,
				Math.min(
					1,
					mu < manyAxis.bend
						? (manyAxis.share * (mu - manyAxis.from)) /
								(manyAxis.bend - manyAxis.from)
						: manyAxis.share +
								((1 - manyAxis.share) * (mu - manyAxis.bend)) /
									(1 - manyAxis.bend),
				),
			) *
			(MW - 1);
		const y = Math.sqrt(Math.max(0, Math.min(1, high / many.high))) * (MH - 1);
		const i = Math.min(MW - 2, Math.floor(x));
		const j = Math.min(MH - 2, Math.floor(y));
		const fx = x - i;
		const fy = y - j;
		const o = (j * MW + i) * 4;
		const p = o + MW * 4;
		const a = (1 - fx) * (1 - fy);
		const b = fx * (1 - fy);
		const c = (1 - fx) * fy;
		const d = fx * fy;
		mR = again[o]! * a + again[o + 4]! * b + again[p]! * c + again[p + 4]! * d;
		mG =
			again[o + 1]! * a +
			again[o + 5]! * b +
			again[p + 1]! * c +
			again[p + 5]! * d;
		mB =
			again[o + 2]! * a +
			again[o + 6]! * b +
			again[p + 2]! * c +
			again[p + 6]! * d;
	}

	const eye = RG + air.eye / 1000;
	return {
		air,
		letThrough,
		again,
		/** The eye's distance from the planet's middle. */
		eye,
		/** What is left of a lamp's light at the eye, by the sine of its height. */
		lampLight(up: number): Rgb {
			lamp(eye, up);
			return [tR, tG, tB];
		},
		/**
		 * The sky's light along a ray rising by the sine `up`, `ahead` the cosine of its turn from a
		 * lamp whose height's sine is `lampUp`, that lamp's own light being 1. The same sum as
		 * ./dome.ts makes on the graphics card.
		 */
		sky(up: number, ahead: number, lampUp: number, halo = 1, count = 24): Rgb {
			const flat = Math.sqrt(1 - up * up) * ahead;
			const lampFlat = Math.sqrt(1 - lampUp * lampUp);
			const facing = flat * lampFlat + up * lampUp;
			const pr = (3 / (16 * Math.PI)) * (1 + facing * facing);
			const pm = hazePhase(facing, air.g) * halo;
			const far = toTop(eye, up);
			let from = 0;
			let pR = 1;
			let pG = 1;
			let pB = 1;
			let r = 0;
			let g = 0;
			let b = 0;
			for (let k = 0; k < count; k++) {
				const to = far * ((k + 1) / count) ** 2;
				const dt = to - from;
				const t = from + dt * 0.5;
				from = to;
				const rp = Math.sqrt(eye * eye + t * t + 2 * eye * up * t);
				const mu = (lampFlat * flat * t + lampUp * (eye + up * t)) / rp;
				at(rp - RG);
				lamp(rp, mu);
				turnedOften(rp - RG, mu);
				const sM = scatters * hazy;
				const qR = Math.exp(-eR * dt);
				const qG = Math.exp(-eG * dt);
				const qB = Math.exp(-eB * dt);
				const sR = BR * clean;
				const sG = BG * clean;
				const sB = BB * clean;
				r +=
					((pR * (1 - qR)) / eR) * ((sR * pr + sM * pm) * tR + (sR + sM) * mR);
				g +=
					((pG * (1 - qG)) / eG) * ((sG * pr + sM * pm) * tG + (sG + sM) * mG);
				b +=
					((pB * (1 - qB)) / eB) * ((sB * pr + sM * pm) * tB + (sB + sM) * mB);
				pR *= qR;
				pG *= qG;
				pB *= qB;
			}
			return [r, g, b];
		},
	};
}

/** How much the haze throws on at the angle whose cosine is `c` (Cornette and Shanks). */
export const hazePhase = (c: number, g: number) =>
	((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + c * c))) /
	((2 + g * g) * (1 + g * g - 2 * g * c) ** 1.5);

const made = new WeakMap<Air, Model>();
/** The model of an air, its tables worked out the first time it is asked for. */
export function modelOf(air: Air) {
	let model = made.get(air);
	if (!model) made.set(air, (model = createModel(air)));
	return model;
}
