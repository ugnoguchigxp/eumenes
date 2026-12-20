import { Painter, surface, bound, W, H, G, R } from "./paint";
import { makeBlocks } from "./plan";
import { drawTown } from "./city";
import { createLake } from "./lake";
import { buildingKit } from "./buildings";
import { atmosphere, backdrop } from "./sky";
import { materials } from "./hall";
import { particles } from "./particles";
import type { SnowGlobeView } from "./index";

/** World units match the 1200 × 760 study. Keep the globe circular on a tall or wide stage. */
export function createScene(c: CanvasRenderingContext2D) {
	const brush = new Painter(c);
	const { hall, plinth, glass, gleam, vignette, grit, outline } =
		materials(brush);
	let globeTransform: DOMMatrix | undefined;
	const clouds = atmosphere();
	const { plots, blocks } = makeBlocks(brush);
	const lake = createLake(brush);
	const flakes = particles(brush, blocks);
	const cityLayer = surface(2016, 2160);
	const dark = matchMedia("(prefers-color-scheme: dark)");
	let buildings: ReturnType<typeof buildingKit>;
	let distance: HTMLCanvasElement;
	let last: SnowGlobeView | undefined;
	let previous = 0,
		t = 0,
		zoom = 0,
		force = 0,
		tilt = 0,
		spin = 0,
		fluidSpin = 0;
	let dirty = true,
		invalid = true,
		held = false,
		shaken = false,
		stopped = false;

	function draw() {
		const { width, height } = c.canvas;
		const u = zoom * zoom * (3 - 2 * zoom);
		const inside = 2.41 * Math.max(width / W, height / H);
		const outside = Math.min(width / 695, height / H);
		const scale = inside + (outside - inside) * u;
		c.setTransform(1, 0, 0, 1, 0, 0);
		if (u > 0) c.drawImage(hall, 0, 0, width, height);
		c.save();
		c.translate(width / 2, height / 2);
		c.scale(scale, scale);
		c.translate(0, -(403 - 23 * u));
		if (u > 0) {
			// Keep floor contact shadow anchored to the hall floor plane while the globe tilts.
			const shadowShift = tilt > 0.001 ? tilt * Math.sin(17 * t) * 4 : 0;
			brush.ellipse(shadowShift, 700, 375, 49, "#040916aa");
			brush.ellipse(shadowShift * 0.6, 704, 300, 37, "#070918");
		}
		if (tilt > 0.001) {
			c.translate(0, 650);
			c.rotate(0.024 * tilt * Math.sin(17 * t));
			c.translate(0, -650);
		}
		// The hit area follows the rendered frame, including camera movement and shaking.
		globeTransform = u > 0 ? c.getTransform() : undefined;
		c.save();
		brush.dot(0, G, R, "#162f42");
		c.clip();
		c.drawImage(distance, -336, 0, 672, 720);
		flakes.motes(false, t);
		if (dirty) {
			drawTown(brush, cityLayer, distance, lake, buildings, plots);
			dirty = false;
		}
		lake.waterfront(cityLayer, u, t);
		flakes.motes(true, t);
		c.globalAlpha = u;
		c.drawImage(glass, -336, 16, 672, 672);
		const gx = -bound(spin * 6 + Math.sin(brush.angle) * 4, -8, 8);
		const gy = bound(tilt * 4, -6, 6);
		c.drawImage(gleam, -336 + gx, 16 + gy, 672, 672);
		c.restore();
		if (u > 0) c.drawImage(plinth, -400, 540, 800, 220);
		c.restore();
		c.setTransform(width / W, 0, 0, height / H, 0, 0);
		if (dark.matches) brush.rect(0, 0, W, H, "rgba(5,13,37,.08)");
		c.drawImage(vignette, 0, 0, W, H);
		c.drawImage(grit, 0, 0, W, H);
	}

	function render(seconds: number, still: boolean, view: SnowGlobeView) {
		const stop = still || view.paused;
		if (last === view && stopped === stop && !dirty && !invalid && !shaken) {
			if (stop) return false;
			if (seconds - previous < 0.031) return true;
		}
		const dt = last && !stopped ? bound(seconds - previous, 0, 0.084) : 0;
		previous = seconds;
		stopped = stop;
		const target = Number(view.outside);
		if (!last) {
			zoom = target;
			brush.angle = view.angle;
		}
		if (last?.season !== view.season) {
			brush.season = view.season;
			tilt = force = spin = fluidSpin = 0;
			buildings = buildingKit(brush);
			distance = brush.paintLayer(672, 720, 3, () => {
				brush.c.translate(336, 0);
				backdrop(brush, clouds);
			});
			dirty = true;
			flakes.replenish(false, t);
		}
		if (shaken || (last && last.shakes !== view.shakes)) {
			tilt = stop ? 0 : 1;
			force = stop ? 0 : 1.2;
			flakes.replenish(!stop, t + view.shakes * 0.01);
			shaken = false;
		}
		if (stop) {
			zoom = target;
			tilt = spin = fluidSpin = 0;
		} else {
			t += dt;
			force *= Math.exp(-1.28 * dt);
			tilt *= Math.exp(-2.35 * dt);
			if (!held && Math.abs(spin) > 0.003) {
				brush.angle += spin * dt;
				spin *= Math.exp(-3.4 * dt);
				dirty = true;
			}
			// Liquid inside the glass lags behind the shell rotation and keeps swirling after it stops.
			const targetFluid = spin * 0.85;
			if (Math.abs(targetFluid) > Math.abs(fluidSpin)) {
				fluidSpin += (targetFluid - fluidSpin) * (1 - Math.exp(-2.8 * dt));
			} else {
				fluidSpin *= Math.exp(-0.7 * dt);
			}
			flakes.drift(dt, t, force, fluidSpin);
			zoom = bound(zoom + ((view.outside ? 1 : -1) * dt) / 2.3, 0, 1);
		}
		last = view;
		draw();
		invalid = false;
		return !stop;
	}
	return {
		render,
		contains(x: number, y: number) {
			if (!globeTransform) return false;
			c.save();
			c.setTransform(globeTransform);
			const hit = c.isPointInPath(outline, x, y);
			c.restore();
			return hit;
		},
		invalidate() {
			invalid = true;
		},
		hold() {
			held = true;
			spin = 0;
		},
		turn(distance: number, milliseconds: number, shake: boolean) {
			brush.angle += distance * 3.9;
			spin = bound((distance * 2400) / milliseconds, -1.2, 1.2);
			// Transfer a portion of the shell's impulse into the liquid vortex.
			fluidSpin = bound(fluidSpin + spin * 0.22, -1.4, 1.4);
			dirty = true;
			shaken ||= shake;
		},
		release(coast: boolean) {
			held = false;
			if (!coast || stopped) spin = 0;
			return brush.angle;
		},
	};
}
