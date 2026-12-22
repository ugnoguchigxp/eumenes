import {
	SPACE_FOCAL,
	project,
	type SpaceCamera,
	type Vec3,
} from "./space/camera";

/**
 * How the viewer's own ship lies under the picture: one camera for space, the deck, the cockpit and
 * the projector, worked out from the shape of the area and from where the hologram stands in it.
 *
 * Places on the ship are in metres from the point of the deck under the eye: +x right, +y up, +z
 * the way the ship flies. The bow lies on the point everything comes from.
 */
export type Bridge = {
	camera: SpaceCamera;
	/** How high the eye is over the deck. */
	eye: number;
	/** Where the cockpit stands, and how far it is turned from the way ahead, to the right (radians). */
	seat: { x: number; z: number; yaw: number };
	/** Half the deck's width to the left and to the right, before `deckShape`. */
	deck: { left: number; right: number };
	/**
	 * Where the projector stands and its radius. `lift`: how far over it the hologram's soles hang,
	 * 0 where it stands on it. Null where the soles are below the picture.
	 */
	pad: { x: number; z: number; radius: number; lift: number } | null;
};

/** The deck ends this far ahead of the eye, in the bow. */
export const DECK_LENGTH = 90;
/** The deck is never wider than this to one side, and never narrower than `slimmest`. */
export const DECK_WIDEST = 9;
const slimmest = 3.5;
/** The projector stands between these distances ahead, and this far inside the deck's edge. */
const padNear = 6;
const padFar = 45;
const padMargin = 0.5;
/** How far the cockpit reaches from its own middle. */
const seatReach = 1.2;
/** The model of the projector: its radius, and how high over its foot its light begins. */
export const PROJECTOR = { radius: 0.495, light: 0.238 };
/** The place in the cockpit the picture is composed on: before the pilot's chest. */
export const SEAT_TARGET = { height: 1.062, ahead: 0.125 };
/** How far off that place is where the cockpit shows at its full size. */
const seatDistance = 3.812;
/** The cockpit is seen from behind, this far to the side of the hologram. */
const seatAngle = Math.PI / 6;

const outline = [
	[0, 1],
	[4, 1],
	[15, 0.97],
	[30, 0.74],
	[50, 0.46],
	[75, 0.17],
	[DECK_LENGTH, 0],
] as const;
/** The deck's shape from stern to bow: its share of the full width this far ahead. */
export function deckShape(z: number) {
	if (z <= 0) return 1;
	for (let i = 1; i < outline.length; i++) {
		const [to, narrow] = outline[i]!;
		if (z > to) continue;
		const [from, wide] = outline[i - 1]!;
		return wide + ((narrow - wide) * (z - from)) / (to - from);
	}
	return 0;
}
const clamp = (value: number, from: number, to: number) =>
	Math.max(from, Math.min(to, value));
/** 0 in a wide area, 1 in one as narrow as a phone's. */
const narrowOf = (aspect: number) => clamp((1.35 - aspect) / 0.55, 0, 1);

export function solveBridge(input: {
	width: number;
	height: number;
	/** Where the hologram's soles are: across from 0 to 1, and down from the top, 0 to 1 and beyond. */
	horizontal: number;
	feet: number;
	/** How many metres the hologram's own camera shows from top to bottom. */
	span: number;
}): Bridge {
	const { horizontal, feet, span } = input;
	const aspect = Math.max(1, input.width) / Math.max(1, input.height);
	const focal = SPACE_FOCAL;
	const narrow = narrowOf(aspect);
	// The cockpit stands across from the hologram, and shrinks where there is little room.
	const side = horizontal < 0.49 ? -1 : 1;
	const room = (side > 0 ? horizontal : 1 - horizontal) * aspect;
	/** The projector's size against the hologram's metres. */
	const projector = Math.min(0.86, 1.22 * aspect);
	const below = feet > 1.05;
	const margin = below ? 0.18 * aspect : (0.51 * projector) / span;
	const scale = clamp(Math.min(aspect / 1.7, (room - margin) / 0.88), 0.34, 1);
	const edge = Math.min(0.222, (0.207 * (16 / 9) * scale) / aspect);
	const distance = seatDistance / scale;
	const down = ((6 + 6 * narrow) * Math.PI) / 180;
	const eye = SEAT_TARGET.height + distance * Math.sin(down);

	// The line of sight is tilted until the cockpit shows where it belongs.
	const place = (across: number, fromTop: number): Vec3 => {
		const x = (2 * across - 1) * aspect;
		const y = 1 - 2 * fromTop;
		const length = Math.hypot(x, y, focal);
		return [x / length, y / length, focal / length];
	};
	const own = place(side > 0 ? edge : 1 - edge, 1 - 0.174 * scale);
	const pitch =
		Math.asin(-Math.sin(down) / Math.hypot(own[1], own[2])) -
		Math.atan2(own[1], own[2]);
	const c = Math.cos(pitch);
	const s = Math.sin(pitch);
	const turned = ([x, y, z]: Vec3): Vec3 => [x, y * c + z * s, z * c - y * s];
	const [seatX, , seatZ] = turned(own);
	const target = { x: seatX * distance, z: seatZ * distance };
	const yaw = ((): number => {
		// From the cockpit the eye lies behind and to the hologram's side.
		const turn =
			Math.atan2(-target.x, -target.z) - side * (Math.PI - seatAngle);
		return Math.atan2(Math.sin(turn), Math.cos(turn));
	})();
	const seat = {
		x: target.x - Math.sin(yaw) * SEAT_TARGET.ahead,
		z: target.z - Math.cos(yaw) * SEAT_TARGET.ahead,
		yaw,
	};

	/** Half the projector's width on the screen for every metre of its distance. */
	const spread = (2 * PROJECTOR.radius * projector) / span / focal;
	const lightAt = PROJECTOR.light / PROJECTOR.radius;
	const column = (2 * horizontal - 1) * aspect;
	/** Where the projector stands for its light to show this far down the picture. */
	function under(fromTop: number) {
		const way = turned(place(horizontal, fromTop));
		if (way[1] >= -1e-6) return null;
		// Its light begins a little over the deck, the higher the larger it is.
		const depth = way[2] * c + way[1] * s;
		const far = eye / (-way[1] + lightAt * spread * depth);
		return { x: far * way[0], z: far * way[2], radius: spread * far * depth };
	}
	/** The same column of the picture, this far ahead. */
	function ahead(z: number) {
		// On the column x / depth stays, and depth follows from the height of its light.
		let radius = 0;
		let depth = z;
		for (let i = 0; i < 12; i++) {
			depth = z * c + (lightAt * radius - eye) * s;
			radius = spread * depth;
		}
		return { x: (column * depth) / focal, z, radius };
	}
	const widest = (z: number) => DECK_WIDEST * deckShape(z);
	const pad = ((): Bridge["pad"] => {
		if (below) return null;
		const exact = under(feet);
		const fits =
			exact &&
			exact.z >= padNear &&
			exact.z <= padFar &&
			Math.abs(exact.x) + exact.radius + padMargin <= widest(exact.z);
		if (fits) return { ...exact, lift: 0 };
		// The hologram hangs in the air: the projector stands as near under it as the deck allows.
		for (
			let z = exact ? clamp(exact.z, padNear, padFar) : padFar;
			z >= padNear;
			z -= 0.1
		) {
			const spot = ahead(z);
			const free = widest(z) - spot.radius - padMargin;
			if (free < 0) continue;
			const x = clamp(spot.x, -free, free);
			const depth = spot.radius / spread;
			const shown = project({ aspect, focal, pitch }, [
				x,
				lightAt * spot.radius - eye,
				z,
			])!;
			const lift = Math.max(0, ((1 - 2 * feet - shown.y) * depth) / focal);
			return { x, z, radius: spot.radius, lift: Math.max(lift, 1e-3) };
		}
		return null;
	})();

	const wide = (x: number, z: number) => x / Math.max(0.05, deckShape(z));
	const half = (to: 1 | -1) =>
		clamp(
			Math.max(
				wide(to * seat.x + seatReach, seat.z),
				pad ? wide(to * pad.x + pad.radius + padMargin, pad.z) : 0,
			),
			slimmest,
			DECK_WIDEST,
		);
	return {
		camera: { aspect, focal, pitch },
		eye,
		seat,
		deck: { left: half(-1), right: half(1) },
		pad,
	};
}

/**
 * The bridge as it is with the usual framing, for a figure of usual height. The worlds are placed
 * for it, so that they do not leap about while the viewer moves the hologram.
 */
export function usualBridge(aspect: number) {
	const narrow = narrowOf(aspect);
	const span = 1.08 * Math.max(1.6, 0.6 / aspect) * (1.25 + 0.12 * narrow);
	return solveBridge({
		width: aspect * 1000,
		height: 1000,
		horizontal: 0.5 + 0.109 * (1 - 0.46 * narrow),
		feet: 0.5 + 0.8 / span - 0.125 * narrow,
		span,
	});
}

/** The part of the picture the deck hides, corner after corner. */
export function deckOutline({ camera, eye, deck }: Bridge) {
	const side = (width: number) =>
		[88, 75, 50, 30, 15, 9, 6, 4.5].flatMap((z) => {
			const spot = project(camera, [width * deckShape(z), -eye, z]);
			return spot ? [[spot.x, spot.y] as const] : [];
		});
	return [...side(-deck.left), ...side(deck.right).reverse()];
}
