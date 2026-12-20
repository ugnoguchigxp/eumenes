import type { createScene } from "./scene";

export const snowGlobeSeasons = [
	"春の桜",
	"夏の蛍",
	"秋の落ち葉",
	"冬の雪",
] as const;
export type SnowGlobeView = {
	season: number;
	outside: boolean;
	paused: boolean;
	angle: number;
	/** One request per shake. The impulse itself is never saved. */
	shakes: number;
};
const key = "eumenes.avatar.snow-globe.view.v1";
const initial = {
	season: 3,
	outside: false,
	paused: false,
	angle: 0,
	shakes: 0,
};

export function readSnowGlobeView(): SnowGlobeView {
	try {
		const value = JSON.parse(
			localStorage.getItem(key) ?? "null",
		) as Partial<SnowGlobeView> | null;
		if (!value) return initial;
		const { season, angle } = value;
		return {
			season:
				typeof season === "number" &&
				Number.isInteger(season) &&
				snowGlobeSeasons[season]
					? season
					: initial.season,
			outside: value.outside === true,
			paused: value.paused === true,
			angle: typeof angle === "number" && Number.isFinite(angle) ? angle : 0,
			shakes: 0,
		};
	} catch {
		return initial;
	}
}

export function saveSnowGlobeView({
	season,
	outside,
	paused,
	angle,
}: SnowGlobeView) {
	try {
		localStorage.setItem(
			key,
			JSON.stringify({ season, outside, paused, angle }),
		);
	} catch {
		/* A blocked storage area does not prevent playing with the globe. */
	}
}

/** The city has a lower edge for pulling back. The hall has a single target for returning. */
export function tapAction(
	outside: boolean,
	height: number,
	y: number,
	onGlobe: boolean,
) {
	if (outside) return onGlobe ? "enter" : "shake";
	const lowerEdge = Math.min(80, Math.max(44, height * 0.1));
	return y >= height - lowerEdge ? "pull-back" : "shake";
}

const seasonLights = [
	[0.86, 0.72, 0.76], // spring sakura
	[0.64, 0.72, 0.84], // summer fireflies/dusk
	[0.86, 0.68, 0.5], // autumn amber
	[0.72, 0.8, 0.9], // winter frost
] as const;
const hallLight = [0.82, 0.72, 0.58] as const;

/** Mounted only while this theme is selected. AvatarStage supplies the only animation clock. */
export function createSnowGlobe(
	host: HTMLElement,
	wake: () => void,
	change: (patch: Partial<SnowGlobeView>) => void,
) {
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d", { alpha: false });
	if (!context) return null;
	const light = new Float32Array(8);
	light[7] = 1;
	canvas.className = "avatar-snow-globe";
	canvas.setAttribute("aria-hidden", "true");
	host.insertBefore(canvas, host.querySelector("canvas"));
	let lost = false,
		disposed = false;
	let scene: ReturnType<typeof createScene> | undefined;
	let view: SnowGlobeView | undefined;
	let enabled = false;
	let drag:
		| {
				id: number;
				x: number;
				y: number;
				last: number;
				time: number;
				distance: number;
				moved: boolean;
				shaken: boolean;
		  }
		| undefined;
	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	const fail = () => {
		if (disposed) return;
		lost = true;
		wake();
	};
	canvas.addEventListener("contextlost", fail, options);
	canvas.addEventListener(
		"pointerdown",
		(event) => {
			if (!enabled || !scene || !event.isPrimary || event.button !== 0) return;
			canvas.setPointerCapture(event.pointerId);
			drag = {
				id: event.pointerId,
				x: event.clientX,
				y: event.clientY,
				last: event.clientX,
				time: event.timeStamp,
				distance: 0,
				moved: false,
				shaken: false,
			};
			scene.hold();
		},
		options,
	);
	canvas.addEventListener(
		"pointermove",
		(event) => {
			if (!drag || drag.id !== event.pointerId || !scene) return;
			if (
				!drag.moved &&
				Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6
			)
				return;
			drag.moved = true;
			const dx = (event.clientX - drag.last) / Math.max(1, canvas.clientWidth);
			const dt = Math.max(10, event.timeStamp - drag.time);
			drag.distance += Math.abs(dx);
			drag.last = event.clientX;
			drag.time = event.timeStamp;
			const shake =
				!drag.shaken &&
				drag.distance > 0.26 &&
				(Math.abs(dx) * 1000) / dt > 1.1;
			drag.shaken ||= shake;
			scene.turn(dx, dt, shake);
			wake();
		},
		options,
	);
	const cancel = () => {
		if (drag) scene?.release(false);
		drag = undefined;
	};
	canvas.addEventListener("lostpointercapture", cancel, options);
	canvas.addEventListener(
		"pointerup",
		(event) => {
			if (!drag || drag.id !== event.pointerId || !scene || !view) return;
			const tap =
				!drag.moved &&
				Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7;
			const angle = scene.release(event.timeStamp - drag.time <= 85);
			drag = undefined;
			if (!tap) return change({ angle });
			const rect = canvas.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			const x = event.clientX - rect.left;
			const y = event.clientY - rect.top;
			const hit =
				view.outside &&
				scene.contains(
					(x * canvas.width) / rect.width,
					(y * canvas.height) / rect.height,
				);
			const action = tapAction(view.outside, rect.height, y, hit);
			change(
				action === "shake"
					? { shakes: view.shakes + 1, angle }
					: { outside: action === "pull-back", angle },
			);
		},
		options,
	);
	function resize() {
		const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
		canvas.width = Math.max(1, Math.round(host.clientWidth * ratio));
		canvas.height = Math.max(1, Math.round(host.clientHeight * ratio));
		scene?.invalidate();
	}
	resize();
	void import("./scene")
		.then(({ createScene }) => {
			if (disposed || lost) return;
			scene = createScene(context);
			wake();
		})
		.catch(fail);
	return {
		get lost() {
			return lost;
		},
		resize,
		render(
			seconds: number,
			still: boolean,
			next: SnowGlobeView,
			interactive: boolean,
		) {
			if (interactive !== enabled) {
				enabled = interactive;
				canvas.classList.toggle("interactive", interactive);
				if (!interactive) cancel();
			}
			view = next;
			const base = seasonLights[next.season] ?? seasonLights[3]!;
			const mix = next.outside ? 0.5 : 0;
			light[0] = base[0] + (hallLight[0] - base[0]) * mix;
			light[1] = base[1] + (hallLight[1] - base[1]) * mix;
			light[2] = base[2] + (hallLight[2] - base[2]) * mix;
			light[3] = next.outside ? 0.28 : 0.24;
			light[4] = -0.35;
			light[5] = 0.45;
			light[6] = next.outside ? 0.34 : 0.22;
			light[7] = next.outside ? 0.8 : 0.65;
			return scene?.render(seconds, still, next) ?? false;
		},
		/** The light of the globe and hall on the figure: r, g, b, amount, dirX, dirY, darkness, floorShadow. */
		light,
		dispose() {
			disposed = true;
			listeners.abort();
			scene = undefined;
			canvas.remove();
			canvas.width = canvas.height = 0;
		},
	};
}
