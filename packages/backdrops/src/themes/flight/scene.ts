import { finish, start } from "../../parts/backdrop-gl";
import { birdStock } from "../../parts/birds/load";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { createClouds } from "../../parts/clouds/march";
import { fullVertex } from "../../parts/clouds/volume";
import { TILE } from "../../parts/noise";
import { createDome, skyUniforms } from "../../parts/sky/dome";
import { skyOf } from "../../parts/sky/lamps";
import { createStars } from "../../parts/sky/stars";
import type { Look } from "../../parts/vision/kinds";
import { createWaters, waterKinds } from "../../parts/waters";
import { airUniforms, airs, setAir } from "./airs";
import { birdFragment, birdVertex, createFlightBirds } from "./birds";
import { cloudLayers } from "./cloud-layers";
import type { FlightPose } from "./course";
import { flightCountries, type FlightCountry } from "./environment";
import { createFinishing } from "./finishing";
import type { Frame } from "./frame";
import { desertAt, desertOasis, footing, groundReady } from "./ground";
import { createHeightMap } from "./height-map";
import { createIceMesh } from "./ice-mesh";
import { oasesAround } from "./oasis";
import { cloudsOf, createPainter, groundUniforms } from "./painter";
import {
	PALMS_SEEN,
	SHADED,
	createPalms,
	palmFragment,
	palmVertex,
	shadeFragment,
	shadeVertex,
} from "./palms";
import { createPictures } from "./pictures";
import { createPrograms } from "./programs";
import { createRings } from "./rings";
import {
	air,
	groundFragment,
	groundVertex,
	iceFragment,
	iceVertex,
	mapFragment,
	skyFragment,
	skyVertex,
} from "./shaders";
import { createStanding } from "./standing";
import { lampOf, moonOf, sunOf } from "./sun";
import { FAR, createView } from "./view";

export type FlightScene = ReturnType<typeof createFlightScene>;

function contextOf(canvas: HTMLCanvasElement): WebGL2RenderingContext {
	const gl = canvas.getContext("webgl2", {
		antialias: false,
		alpha: false,
		depth: false,
		stencil: false,
		powerPreference: "high-performance",
		preserveDrawingBuffer: false,
	});
	if (!gl) throw new Error("Flight unavailable");
	if (!gl.getExtension("EXT_color_buffer_float"))
		throw new Error("Flight unavailable: no float pictures");
	return gl;
}

/**
 * The flight drawn with WebGL2 alone: rings of ground shaped in the vertex shader around the eye
 * (each fixed to the world's grid, so nothing swims), the country's own surface worked out per
 * pixel, and the sky behind, into a multisampled picture in linear light (./painter.ts); then the
 * clouds, marched through at half the size; then both put together and brought to the screen's
 * range (./finishing.ts).
 */
export function createFlightScene(
	canvas: HTMLCanvasElement,
	seed = 0,
	look: Readonly<Look> = { vision: "none" },
) {
	const gl = contextOf(canvas);
	const programs = createPrograms(gl);
	for (const land of flightCountries) {
		programs.start(land, groundVertex(land), groundFragment(land));
		programs.start(`${land} map`, fullVertex, mapFragment(land));
	}
	programs.start("ice", iceVertex, iceFragment);
	const ice = createIceMesh(gl, FAR);
	programs.start("palms", palmVertex, palmFragment);
	programs.start("palms' shade", shadeVertex, shadeFragment);
	const palms = createPalms(gl);
	programs.start("birds", birdVertex, birdFragment);
	const birds = createFlightBirds(gl, seed);
	let disposed = false;
	// They come once their files are read; the flight goes on without them if they cannot be.
	void birdStock()
		.then((stock) => {
			if (!disposed && !gl.isContextLost()) birds.take(stock);
		})
		.catch(() => {});
	const sky = finish(gl, start(gl, skyVertex, skyFragment), [
		"uSkyRay",
		...skyUniforms,
	]);
	const dome = createDome(gl, true);
	const stars = createStars(gl);
	const clouds = createClouds(gl, { air, airUniforms });
	const finishing = createFinishing(gl, clouds);
	const rings = createRings(gl);
	const empty = gl.createVertexArray();
	const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
	const waters = createWaters(gl, anisotropy);
	const standing = createStanding(gl, anisotropy);
	const pictures = createPictures(gl, clouds);
	const heights = createHeightMap(gl, { programs, standing, empty });
	const view = createView();
	const paint = createPainter(gl, {
		programs,
		sky,
		dome,
		stars,
		clouds,
		waters,
		standing,
		rings,
		ice,
		palms,
		birds,
		heights,
		pictures,
		empty,
	});
	/** Device pixels per CSS pixel. */
	let finer = 1;
	/** When the last picture was drawn, on the flight's clock. */
	let drawnAt: number | undefined;

	/** The country's own water moved on; far enough above it, it stands still. */
	function moveWaters(land: FlightCountry, { y }: FlightPose, seconds: number) {
		if (land === "ocean") waters.move(waterKinds.sea, seconds);
		if (land === "clouds")
			waters.move(waterKinds.pond, seconds, y - footing.clouds.water);
		if (land === "glacier")
			waters.move(waterKinds.fjord, seconds, y - footing.glacier.water);
	}
	/** The oasis nearest the flight and how far off it is, its water, its palms and their shade made ready. */
	function nearOasis(
		land: FlightCountry,
		pose: FlightPose,
		sunDir: Frame["sunDir"],
		seconds: number,
	): Pick<Frame, "oasis" | "toOasis"> {
		const from = [pose.tile[0] * TILE, pose.tile[1] * TILE] as const;
		const oasis =
			land === "desert"
				? oasesAround(desertOasis, from[0] + pose.x, from[1] + pose.z, ...from)
						.near[0]
				: undefined;
		if (!oasis) return { oasis, toOasis: Number.POSITIVE_INFINITY };
		const toOasis = Math.hypot(
			oasis.x - from[0] - pose.x,
			oasis.z - from[1] - pose.z,
		);
		waters.move(waterKinds.pond, seconds, toOasis - oasis.radius * 1.4);
		if (toOasis < PALMS_SEEN) {
			palms.plant(oasis, desertAt);
			if (toOasis < SHADED) {
				const shade = programs.of("palms' shade", ["uSunDir"]);
				palms.shadow(shade.program, shade.at.uSunDir!, sunDir);
			}
		}
		return { oasis, toOasis };
	}

	return {
		/** Has the country's mountains or dunes made, if they are not yet: some seconds' work, off the page's thread. */
		raise(done: () => void, failed: () => void, land: FlightCountry) {
			standing.make(land, done, failed);
		},
		/** Whether this country can be drawn: its mountains or dunes are made. */
		ready: (land: FlightCountry) => groundReady(land) && standing.whole(land),
		/** `pixels`: device pixels per CSS pixel. */
		resize(cssWidth: number, cssHeight: number, pixels: number) {
			finer = pixels;
			canvas.width = Math.max(1, Math.round(cssWidth * pixels));
			canvas.height = Math.max(1, Math.round(cssHeight * pixels));
			pictures.resize(canvas.width, canvas.height);
		},
		draw(
			land: FlightCountry,
			pose: FlightPose,
			light: Atmosphere,
			seconds: number,
			/** One picture that stays: the stars do not twinkle. */
			still: boolean,
		) {
			if (gl.isContextLost()) return;
			view.aim(pose, pictures.width / pictures.height);
			const sunDir = lampOf(light, pose.centre, land);
			const { month } = light.sky;
			const heaven = skyOf(airs[land].sky, {
				sun: sunOf(light.sky.sun, pose.centre, land),
				moon: moonOf(light.sky.moon, month, pose.centre, land),
				month,
			});
			dome.update(heaven);
			const map = heights.follow(land, pose);
			moveWaters(land, pose, seconds);
			// (The lakes under the clouds are seen from high up: the clouds alone in them are enough, and
			// nothing is drawn upside down for them.)
			const water = land === "glacier" ? footing.glacier.water : undefined;
			if (land === "glacier") ice.follow(pose.x, pose.z, pose.tile);
			const near = nearOasis(land, pose, sunDir, seconds);
			birds.update(
				land,
				pose,
				light,
				view.across,
				still ? 0 : Math.min(0.25, Math.max(0, seconds - (drawnAt ?? seconds))),
			);
			drawnAt = seconds;
			const frame: Frame = {
				land,
				pose,
				light,
				seconds,
				still,
				sunDir,
				heaven,
				view,
				ground: programs.of(land, groundUniforms),
				map,
				water,
				...near,
			};
			if (water !== undefined && pose.y > water) {
				pictures.ontoReflection();
				paint(frame, true);
			}
			pictures.ontoScene();
			paint(frame, false);
			gl.disable(gl.DEPTH_TEST);
			pictures.resolve();

			const layer = cloudLayers[land];
			if (layer) {
				clouds.draw({
					...cloudsOf(layer, pose),
					ray: view.skyRay,
					eye: [pose.x, pose.y, pose.z],
					visibility: airs[land].visibility,
					scene: pictures.scene,
					light: (at) => setAir(gl, at, dome.map, frame),
				});
				gl.bindVertexArray(empty);
			}
			finishing.paint(frame, pictures, look.vision, finer);
		},
		/** Metres to the nearest bird in the picture, for tests. */
		get nearestBird() {
			return birds.nearest;
		},
		loseContext() {
			gl.getExtension("WEBGL_lose_context")?.loseContext();
		},
		dispose() {
			disposed = true;
			standing.stop();
			if (gl.isContextLost()) return;
			const made = [standing, palms, birds, ice, programs, finishing, clouds];
			for (const one of [
				...made,
				dome,
				stars,
				rings,
				waters,
				pictures,
				heights,
			])
				one.dispose();
			gl.deleteProgram(sky.program);
			gl.deleteVertexArray(empty);
		},
	};
}
