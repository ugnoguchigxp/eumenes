import {
	HalfFloatType,
	LinearFilter,
	Matrix3,
	RGBAFormat,
	Vector3,
	WebGLRenderTarget,
	type Texture,
	type WebGLRenderer,
} from "three";
import { onlyPrepares } from "../compile-ahead";
import { broughtBack, type Sight } from "./fire";
import { sketchFollows } from "./manga";

/** What a manga page is drawn from (./manga.ts), kept from one frame to the next. */
export function createSketch(renderer: WebGLRenderer) {
	const uniforms = {
		uSketch: { value: null as Texture | null },
		uSketchBefore: { value: null as Texture | null },
		uFollows: { value: 0 },
		uSketchBack: { value: new Matrix3() },
		uSketchShift: { value: new Vector3() },
	};
	let made: [WebGLRenderTarget, WebGLRenderTarget] | undefined;
	let last: { clock: number; sight: Sight } | undefined;
	function drop() {
		for (const one of made ?? []) one.dispose();
		made = last = undefined;
		uniforms.uSketch.value = uniforms.uSketchBefore.value = null;
	}
	function picturesOf(width: number, height: number) {
		if (made?.[0].width === width && made[0].height === height) return made;
		drop();
		const picture = () =>
			new WebGLRenderTarget(width, height, {
				type: HalfFloatType,
				format: RGBAFormat,
				minFilter: LinearFilter,
				magFilter: LinearFilter,
				depthBuffer: false,
			});
		return (made = [picture(), picture()]);
	}
	return {
		/** To be among those of the boards that draw it and that show it. */
		uniforms,
		/** Makes that of a picture of this size, seen so at `clock` seconds: `lay` draws it. */
		draw(
			{ width, height }: { width: number; height: number },
			clock: number,
			sight: Sight,
			lay: (onto: WebGLRenderTarget) => void,
		) {
			const pictures = picturesOf(width, height);
			const [now, before] = pictures;
			const follows = sketchFollows(clock, last?.clock);
			uniforms.uFollows.value = follows ? 1 : 0;
			if (follows && last) {
				const { back, shift } = broughtBack(sight, last.sight);
				uniforms.uSketchBack.value.fromArray(back);
				uniforms.uSketchShift.value.fromArray(shift);
			}
			// Neither is read while it is drawn onto.
			uniforms.uSketch.value = null;
			uniforms.uSketchBefore.value = before.texture;
			lay(now);
			uniforms.uSketch.value = now.texture;
			uniforms.uSketchBefore.value = null;
			if (onlyPrepares(renderer)) return;
			pictures.reverse();
			last = { clock, sight };
		},
		/** Gives its pictures back. Not while another look is only prepared: this one is still shown. */
		rest() {
			if (!last || !onlyPrepares(renderer)) drop();
		},
		dispose: drop,
	};
}
