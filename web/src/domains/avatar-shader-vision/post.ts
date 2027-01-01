import {
	Color,
	HalfFloatType,
	LinearFilter,
	RGBAFormat,
	Vector2,
	Vector3,
	WebGLRenderTarget,
	type Object3D,
} from "three";
import { createBoards } from "@eumenes/backdrops/parts/vision/boards";
import type { Element } from "@eumenes/backdrops/parts/elements/kinds";
import {
	createVisionPass,
	depthOf,
	type VisionView,
} from "@eumenes/backdrops/parts/vision/three";
import type { AvatarShaderRenderArgs } from "../avatar-shader-core";

/** The figure made soft, for its glow. */
const soften = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uAlong;
void main() {
	vec4 sum = texture2D(uFrom, vUv) * 0.227;
	sum += (texture2D(uFrom, vUv + uAlong * 1.385) + texture2D(uFrom, vUv - uAlong * 1.385)) * 0.316;
	sum += (texture2D(uFrom, vUv + uAlong * 3.231) + texture2D(uFrom, vUv - uAlong * 3.231)) * 0.0705;
	gl_FragColor = sum;
}
`;
/** Both bring their light along with how much they cover (premultiplied). */
const glowing = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFigure;
uniform sampler2D uGlow;
void main() {
	vec4 own = texture2D(uFigure, vUv);
	vec4 glow = texture2D(uGlow, vUv);
	float covers = max(own.a, clamp(glow.g * 0.5, 0.0, 0.7));
	gl_FragColor = vec4(min(own.rgb + glow.rgb * 0.45, vec3(covers)), covers);
}
`;
const picture = (width: number, height: number, samples = 0) =>
	new WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
		type: HalfFloatType,
		format: RGBAFormat,
		minFilter: LinearFilter,
		magFilter: LinearFilter,
		depthBuffer: samples > 0,
		samples,
	});

/** Draws the figure apart, then its glow, and puts them together over what is there. */
export function createGlowPost(renderer: AvatarShaderRenderArgs["renderer"]) {
	const uniforms = {
		uFrom: { value: null as WebGLRenderTarget["texture"] | null },
		uFigure: { value: null as WebGLRenderTarget["texture"] | null },
		uGlow: { value: null as WebGLRenderTarget["texture"] | null },
		uAlong: { value: new Vector2() },
	};
	const boards = createBoards(renderer, uniforms);

	type Pictures = {
		figure: WebGLRenderTarget;
		glow: readonly [WebGLRenderTarget, WebGLRenderTarget];
	};
	let made: Pictures | undefined;
	const size = new Vector2();
	const before = new Color();
	function drop() {
		for (const one of made ? [made.figure, ...made.glow] : []) one.dispose();
		made = undefined;
	}
	function picturesOf(width: number, height: number, samples: number) {
		if (made?.figure.width === width && made.figure.height === height)
			return made;
		drop();
		const quarter = [Math.ceil(width / 4), Math.ceil(height / 4)] as const;
		return (made = {
			figure: picture(width, height, samples),
			glow: [picture(...quarter), picture(...quarter)],
		});
	}

	return {
		render({ scene, camera }: AvatarShaderRenderArgs) {
			renderer.getDrawingBufferSize(size);
			const { figure, glow } = picturesOf(
				size.x,
				size.y,
				Math.min(4, renderer.capabilities.maxSamples),
			);
			const target = renderer.getRenderTarget();
			const { autoClear } = renderer;
			renderer.getClearColor(before);
			const clearAlpha = renderer.getClearAlpha();
			renderer.autoClear = false;
			renderer.setClearColor(0x000000, 0);
			renderer.setRenderTarget(figure);
			renderer.clear(true, true, false);
			renderer.render(scene, camera);

			uniforms.uFrom.value = figure.texture;
			uniforms.uAlong.value.set(1.4 / glow[0].width, 0);
			boards.draw(soften, glow[0]);
			uniforms.uFrom.value = glow[0].texture;
			uniforms.uAlong.value.set(0, 1.4 / glow[1].height);
			boards.draw(soften, glow[1]);
			uniforms.uFigure.value = figure.texture;
			uniforms.uGlow.value = glow[1].texture;
			// Drawn over a cockpit, it leaves that where the figure is not.
			renderer.setRenderTarget(target);
			if (autoClear) renderer.clear(true, true, false);
			boards.draw(glowing, target, !autoClear);
			renderer.autoClear = autoClear;
			renderer.setClearColor(before, clearAlpha);
		},
		/** Gives its pictures back; they are made again when next drawn. */
		rest: drop,
		dispose() {
			drop();
			boards.dispose();
		},
	};
}

/**
 * Over what is there. Shadows and lights have no depth, and so no dots: they are laid as they
 * were drawn, but not right beside what has, whose own soft rim would show.
 */
const laid = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFigure;
uniform sampler2D uDrawn;
uniform sampler2D uDepth;
void main() {
	gl_FragColor = texture2D(uFigure, vUv);
	if (gl_FragColor.a > 0.0) return;
	vec2 texel = 1.5 / vec2(textureSize(uDepth, 0));
	float least = 1.0;
	for (int i = 0; i < 9; i++) least = min(least, texture2D(uDepth, vUv + vec2(i % 3 - 1, i / 3 - 1) * texel).r);
	if (least >= 0.9999999) gl_FragColor = texture2D(uDrawn, vUv);
}
`;
/** What an element's air carries has all of the figure in it already, its shadows too. */
const over = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFigure;
void main() {
	gl_FragColor = texture2D(uFigure, vUv);
}
`;
/** From how large a step in depth on there is an outline, in metres. */
const step = 0.03;

/** Draws the figure apart, and lays it over what is there anew: in dots, or as an element, with what leaves it for the air round it. */
export function createPaintedPost(
	renderer: AvatarShaderRenderArgs["renderer"],
	vision: "pixel" | Element,
) {
	const uniforms = {
		uFigure: { value: null as WebGLRenderTarget["texture"] | null },
		uDrawn: { value: null as WebGLRenderTarget["texture"] | null },
		uDepth: { value: null as WebGLRenderTarget["depthTexture"] },
	};
	const boards = createBoards(renderer, uniforms);
	const pass = createVisionPass(renderer, "figure");
	let made: WebGLRenderTarget | undefined;
	const size = new Vector2();
	const before = new Color();
	const place = new Vector3();
	const eye = new Vector3();
	const ahead = new Vector3();
	const feet = new Vector3();
	function drop() {
		pass.rest();
		made?.depthTexture?.dispose();
		made?.dispose();
		made = undefined;
	}
	function pictureOf(width: number, height: number) {
		if (made?.width === width && made.height === height) return made;
		made?.depthTexture?.dispose();
		made?.dispose();
		made = picture(
			width,
			height,
			Math.min(4, renderer.capabilities.maxSamples),
		);
		made.depthTexture = depthOf(width, height);
		return made;
	}
	return {
		render({ scene, camera, time }: AvatarShaderRenderArgs, root: Object3D) {
			renderer.getDrawingBufferSize(size);
			const figure = pictureOf(size.x, size.y);
			const target = renderer.getRenderTarget();
			const { autoClear } = renderer;
			renderer.getClearColor(before);
			const clearAlpha = renderer.getClearAlpha();
			renderer.autoClear = false;
			renderer.setClearColor(0x000000, 0);
			renderer.setRenderTarget(figure);
			renderer.clear(true, true, false);
			renderer.render(scene, camera);
			root.getWorldPosition(feet);
			const away = place
				.copy(feet)
				.sub(camera.getWorldPosition(eye))
				.dot(camera.getWorldDirection(ahead));
			const painted = pass.paint(vision, figure, {
				camera: camera as VisionView["camera"],
				clock: time,
				pixels: renderer.getPixelRatio(),
				figure: { keen: (0.1 * away) / step, away, feet: feet.toArray() },
			});
			uniforms.uFigure.value = painted.texture;
			uniforms.uDrawn.value = figure.texture;
			uniforms.uDepth.value = figure.depthTexture;
			renderer.setRenderTarget(target);
			if (autoClear) renderer.clear(true, true, false);
			boards.draw(vision === "pixel" ? laid : over, target, !autoClear);
			renderer.autoClear = autoClear;
			renderer.setClearColor(before, clearAlpha);
		},
		rest: drop,
		dispose() {
			drop();
			pass.dispose();
			boards.dispose();
		},
	};
}
