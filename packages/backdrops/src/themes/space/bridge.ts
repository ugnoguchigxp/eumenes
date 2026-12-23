import { SPACE_FOCAL, project, type SpaceCamera, type Vec3 } from "./camera";

/**
 * How the viewer's own ship lies under the picture: one camera for space, the deck, the cockpit and
 * the projector, worked out from the shape of the area and from where the hologram stands in it.
 *
 * Places on the ship are in metres from the point of the deck under the eye: +x right, +y up, +z
 * the way the ship flies.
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
	 * Where the projector stands and its radius: under the hologram's soles, or nearer where the deck
	 * has no room for it there. Null where the soles are below the picture.
	 */
	pad: { x: number; z: number; radius: number } | null;
};

/**
 * The deck's sides run straight up to `start` metres ahead of the eye and round off into a blunt bow
 * that ends at `end`. `round`: 2 would be half an ellipse, more comes nearer to a square end.
 */
export const BOW = { start: 20, end: 36, round: 3 } as const;
/** The deck is never wider than this to one side, and never narrower than `slimmest`. */
export const DECK_WIDEST = 9;
const slimmest = 4.6;
/** The projector stands no further ahead than this, and this far inside the deck's edge. */
const padFar = 30;
const padNear = 5;
const padMargin = 0.5;
/** How far the cockpit reaches from its own middle. */
const seatReach = 1.2;
/** The model of the projector: its radius, and how high over its foot its light begins. */
export const PROJECTOR = { radius: 0.495, light: 0.238 };
/** The projector's size against the metres of the figure over it, smaller in a narrow area. */
export const projectorScale = (aspect: number) => Math.min(0.86, 1.22 * aspect);
/** The place in the cockpit the picture is composed on: before the pilot's chest. */
export const SEAT_TARGET = { height: 1.062, ahead: 0.125 };
/** How far off that place is where the cockpit shows at its full size. */
const seatDistance = 3.812;
/** The cockpit is seen from behind, this far to the side of the hologram. */
const seatAngle = Math.PI / 6;

const clamp = (value: number, from: number, to: number) =>
	Math.max(from, Math.min(to, value));
/** The deck's shape from stern to bow: its share of the full width this far ahead. */
export function deckShape(z: number) {
	const part = clamp((z - BOW.start) / (BOW.end - BOW.start), 0, 1);
	return (1 - part ** BOW.round) ** (1 / BOW.round);
}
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
	const projector = projectorScale(aspect);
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
	const camera = { aspect, focal, pitch };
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
		// Its light begins a little over the deck, the higher the larger it is.
		const depth = way[2] * c + way[1] * s;
		const drop = lightAt * spread * depth - way[1];
		if (drop < 1e-6) return null;
		const far = eye / drop;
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
	const pad = ((): Bridge["pad"] => {
		if (below) return null;
		const exact = under(feet);
		let z = Math.min(exact?.z ?? padFar, padFar);
		// Where it finds no room on the deck it stands nearer in the same column of the picture, and
		// the hologram hangs in the air over it.
		for (; z > padNear; z -= 0.1) {
			const { x, radius } = ahead(z);
			if (
				Math.abs(x) + radius + padMargin <=
				DECK_WIDEST * deckShape(z + radius)
			)
				break;
		}
		return exact && z === exact.z ? exact : ahead(Math.max(z, padNear));
	})();

	const wide = (x: number, z: number) => x / Math.max(0.05, deckShape(z));
	const half = (to: 1 | -1) =>
		clamp(
			Math.max(
				wide(to * seat.x + seatReach, seat.z),
				pad ? wide(to * pad.x + pad.radius + padMargin, pad.z + pad.radius) : 0,
			),
			slimmest,
			DECK_WIDEST,
		);
	return {
		camera,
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
		[36, 35.6, 34.5, 32, 28, 24, 20, 9, 6, 4.5].flatMap((z) => {
			const spot = project(camera, [width * deckShape(z), -eye, z]);
			return spot ? [[spot.x, spot.y] as const] : [];
		});
	return [...side(-deck.left), ...side(deck.right).reverse()];
}
