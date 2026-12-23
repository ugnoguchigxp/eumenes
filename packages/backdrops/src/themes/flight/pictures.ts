import type { Clouds } from "../../parts/clouds/march";

/** The pictures drawn into: multisampled, then resolved for the later passes to read. */
export function createPictures(gl: WebGL2RenderingContext, clouds: Clouds) {
	const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
	const msColour = gl.createRenderbuffer();
	const msDepth = gl.createRenderbuffer();
	const msFrame = gl.createFramebuffer();
	const sceneTexture = gl.createTexture();
	const sceneFrame = gl.createFramebuffer();
	const reflectTexture = gl.createTexture();
	const reflectDepth = gl.createRenderbuffer();
	const reflectFrame = gl.createFramebuffer();
	/** The glow: what is bright, at half the size, then softened at a quarter, an eighth and a sixteenth. */
	const glows = Array.from({ length: 4 }, () => ({
		texture: gl.createTexture(),
		frame: gl.createFramebuffer(),
		width: 1,
		height: 1,
	}));
	let width = 1;
	let height = 1;
	let halfWidth = 1;
	let halfHeight = 1;
	function picture(
		texture: WebGLTexture | null,
		frame: WebGLFramebuffer | null,
		w: number,
		h: number,
	) {
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA16F,
			w,
			h,
			0,
			gl.RGBA,
			gl.HALF_FLOAT,
			null,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			texture,
			0,
		);
	}
	/** The multisampled picture, its colour and its depth. */
	function multisampled() {
		gl.bindRenderbuffer(gl.RENDERBUFFER, msColour);
		gl.renderbufferStorageMultisample(
			gl.RENDERBUFFER,
			samples,
			gl.RGBA16F,
			width,
			height,
		);
		gl.bindRenderbuffer(gl.RENDERBUFFER, msDepth);
		gl.renderbufferStorageMultisample(
			gl.RENDERBUFFER,
			samples,
			gl.DEPTH_COMPONENT24,
			width,
			height,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, msFrame);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.RENDERBUFFER,
			msColour,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			msDepth,
		);
	}
	/** Makes them all anew at the size now, the clouds' own with them. */
	function make() {
		multisampled();
		picture(sceneTexture, sceneFrame, width, height);
		clouds.resize(width, height);
		picture(reflectTexture, reflectFrame, halfWidth, halfHeight);
		glows.forEach((glow, i) => {
			glow.width = Math.max(1, Math.ceil(width / 2 ** (i + 1)));
			glow.height = Math.max(1, Math.ceil(height / 2 ** (i + 1)));
			picture(glow.texture, glow.frame, glow.width, glow.height);
		});
		gl.bindFramebuffer(gl.FRAMEBUFFER, reflectFrame);
		gl.bindRenderbuffer(gl.RENDERBUFFER, reflectDepth);
		gl.renderbufferStorage(
			gl.RENDERBUFFER,
			gl.DEPTH_COMPONENT24,
			halfWidth,
			halfHeight,
		);
		gl.framebufferRenderbuffer(
			gl.FRAMEBUFFER,
			gl.DEPTH_ATTACHMENT,
			gl.RENDERBUFFER,
			reflectDepth,
		);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	}
	make();
	return {
		/** The land and the sky, resolved. */
		scene: sceneTexture,
		/** What the water mirrors, at half the size. */
		reflection: reflectTexture,
		glows,
		get width() {
			return width;
		},
		get height() {
			return height;
		},
		resize(w: number, h: number) {
			width = w;
			height = h;
			halfWidth = Math.max(1, Math.ceil(w / 2));
			halfHeight = Math.max(1, Math.ceil(h / 2));
			if (!gl.isContextLost()) make();
		},
		/** What is drawn next goes into the reflection. */
		ontoReflection() {
			gl.bindFramebuffer(gl.FRAMEBUFFER, reflectFrame);
			gl.viewport(0, 0, halfWidth, halfHeight);
		},
		/** What is drawn next goes into the multisampled picture. */
		ontoScene() {
			gl.bindFramebuffer(gl.FRAMEBUFFER, msFrame);
			gl.viewport(0, 0, width, height);
		},
		/** The multisampled picture into `scene`. */
		resolve() {
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msFrame);
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sceneFrame);
			gl.blitFramebuffer(
				0,
				0,
				width,
				height,
				0,
				0,
				width,
				height,
				gl.COLOR_BUFFER_BIT,
				gl.NEAREST,
			);
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
		},
		dispose() {
			for (const glow of glows) {
				gl.deleteTexture(glow.texture);
				gl.deleteFramebuffer(glow.frame);
			}
			for (const texture of [sceneTexture, reflectTexture])
				gl.deleteTexture(texture);
			for (const buffer of [reflectDepth, msColour, msDepth])
				gl.deleteRenderbuffer(buffer);
			for (const frame of [reflectFrame, msFrame, sceneFrame])
				gl.deleteFramebuffer(frame);
		},
	};
}
export type Pictures = ReturnType<typeof createPictures>;
