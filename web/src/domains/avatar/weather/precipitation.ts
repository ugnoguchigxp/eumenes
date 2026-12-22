import {
	Color,
	Float32BufferAttribute,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NormalBlending,
	type PerspectiveCamera,
	Scene,
	ShaderMaterial,
	Vector2,
	Vector3,
	type WebGLRenderer,
} from "three";
import { createRandom } from "../backdrop-gl";
import type { Atmosphere } from "../climate/atmosphere";

/** Motion and shelter state of the viewer, driving both 3D precipitation and window glass drops. */
export type WeatherMotion = {
	/** Viewer position in world space [x, y, z] used to wrap precipitation smoothly around the camera. */
	origin: readonly [number, number, number];
	/** Viewer world-space velocity [vx, vy, vz] in m/s. */
	velocity: readonly [number, number, number];
	/** Scalar viewer speed in m/s. */
	speed: number;
	/** Elapsed frame time in seconds. */
	dt: number;
	/** Reduced-motion static picture mode. */
	still: boolean;
	/** 0..1: how strongly the glass/viewer is sheltered by a roof or tunnel (suppresses new glass drops). */
	shelter?: number;
	/** 0..1: inside a tunnel (cuts off outdoor rain and snow). */
	tunnel?: number;
	/** Metres of overhead canopy depth in front of the window (-z). Used by the train station canopy. */
	canopyDepth?: number;
};

const RAIN_COUNT = 5200;
const SNOW_COUNT = 4800;
const RAIN_NEAR = new Vector3(16, 11, 16);
const RAIN_FAR = new Vector3(42, 20, 42);
const SNOW_NEAR = new Vector3(14, 10, 14);
const SNOW_FAR = new Vector3(36, 18, 36);
const STILL_CLOCK = 12.7;

const wrap01 = (value: number, span: number) => {
	const r = (value % span) / span;
	return r < 0 ? r + 1 : r;
};

const rainVertex = /* glsl */ `
attribute vec4 aSeed;
attribute vec4 aParam;

uniform vec3 uOriginNear;
uniform vec3 uOriginFar;
uniform vec3 uFallNearSlow;
uniform vec3 uFallNearFast;
uniform vec3 uFallFarSlow;
uniform vec3 uFallFarFast;
uniform vec3 uVelocity;
uniform vec3 uWind;
uniform vec3 uBoxNear;
uniform vec3 uBoxFar;
uniform vec3 uSunDir;
uniform float uRain;
uniform float uTunnel;
uniform float uCanopyDepth;
uniform float uTanHalf;
uniform float uViewHeight;
uniform float uTime;

varying vec2 vUv;
varying float vAlpha;
varying float vScatter;
varying float vSeed;

void main() {
	vUv = position.xy + 0.5;
	vSeed = aSeed.w;
	float isFar = step(0.55, aSeed.w);
	vec3 boxSize = mix(uBoxNear, uBoxFar, isFar);
	vec3 originFrac = mix(uOriginNear, uOriginFar, isFar);

	float fastBand = step(0.5, aParam.x);
	float dropFall = mix(11.6, 16.4, fastBand);
	vec3 vDrop = vec3(uWind.x * aParam.y, -dropFall, uWind.z * aParam.y);
	// Two exact wrapped drift streams avoid any wrap-seam jump while keeping speed parallax.
	vec3 fallFrac = isFar > 0.5
		? mix(uFallFarSlow, uFallFarFast, fastBand)
		: mix(uFallNearSlow, uFallNearFast, fastBand);
	vec3 cell = fract(aSeed.xyz + fallFrac - originFrac) - 0.5;
	vec3 rel = cell * boxSize;

	// Density cull so drizzle is naturally sparser than heavy rain.
	float isActive = step(aParam.z, 0.08 + 0.92 * uRain);

	// Canopy and tunnel occlusion in viewer-relative coordinates (train window looks along -z).
	float inCanopy = step(0.01, uCanopyDepth)
		* step(-uCanopyDepth, rel.z)
		* step(rel.z, 2.0)
		* step(rel.y, 2.3);
	float visible = isActive * (1.0 - uTunnel) * (1.0 - inCanopy);

	float dist = length(rel);
	if (visible < 0.5 || dist < 0.35) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		vAlpha = 0.0;
		vScatter = 0.0;
		return;
	}

	// Relative velocity of the raindrop with respect to the moving viewer.
	vec3 vRel = vDrop - uVelocity;
	float vLen = max(length(vRel), 0.1);
	vec3 velDir = vRel / vLen;
	vec3 viewDir = rel / dist;

	// Construct a billboard basis aligned with relative velocity; smoothly handle head-on streaks.
	float align = dot(viewDir, velDir);
	float headOn = smoothstep(0.88, 0.995, abs(align));
	vec3 crossAxis = cross(viewDir, velDir);
	float crossLen = length(crossAxis);
	vec3 sideFallback = abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	vec3 side = crossLen > 1e-4 ? crossAxis / crossLen : normalize(cross(viewDir, sideFallback));
	vec3 along = normalize(mix(velDir, cross(side, viewDir), headOn));

	float streakLen = clamp(vLen * 0.028 * (0.72 + 0.56 * aParam.w), 0.14, 1.45);
	streakLen = mix(streakLen, 0.032 + 0.02 * aParam.w, headOn);

	// Sub-pixel width clamping to prevent shimmering at distance, conserving apparent brightness.
	float pxWorld = (2.0 * dist * uTanHalf) / max(uViewHeight, 1.0);
	float baseWidth = (0.012 + 0.009 * aParam.w) * (1.0 + 0.38 * isFar);
	float drawnWidth = max(baseWidth, pxWorld * 1.55);
	float thinFade = mix(0.32, 1.0, clamp(baseWidth / drawnWidth, 0.0, 1.0));

	// Distance and near-plane fades, plus broad rain-curtain gusts so rain never looks uniform.
	float boxEdge = max(abs(cell.x), max(abs(cell.y), abs(cell.z)));
	float edgeFade = 1.0 - smoothstep(0.38, 0.5, boxEdge);
	float nearFade = smoothstep(0.95, 2.35, dist);
	float gust = 0.72 + 0.28 * sin(rel.x * 0.09 + uTime * 0.45 + rel.z * 0.06)
		* cos(rel.z * 0.08 - uTime * 0.31);

	vec3 worldPos = cameraPosition + rel + side * (position.x * drawnWidth) + along * (position.y * streakLen);
	gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);

	// Subtle Mie-like forward/side scattering when rain is backlit or sidelit by the sun or moon.
	float scatter = pow(max(dot(viewDir, uSunDir), 0.0), 4.0) * 0.65 + 0.35;
	vScatter = scatter;

	// Energy fades slightly when stretched fast so fast rain stays crisp rather than milky.
	float speedThin = 1.0 / (1.0 + 0.018 * max(0.0, vLen - 15.0));
	float layerAlpha = mix(0.56, 0.36, isFar);
	vAlpha = layerAlpha * uRain * thinFade * edgeFade * nearFade * gust * speedThin * visible;
}
`;

const rainFragment = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uSunColour;
uniform float uSunStrength;

varying vec2 vUv;
varying float vAlpha;
varying float vScatter;
varying float vSeed;

void main() {
	if (vAlpha < 0.004) discard;
	float x = (vUv.x - 0.5) * 2.0;
	// Teardrop profile along the streak: leading tip is at vUv.y = 1 (along = +velDir), tail at 0.
	float tip = vUv.y;
	float coreWidth = mix(0.36, 0.95, smoothstep(0.0, 0.35, tip));
	float across = 1.0 - smoothstep(0.0, coreWidth, abs(x));
	float along = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
	float profile = across * (0.28 + 0.72 * smoothstep(0.0, 0.65, tip)) * along;
	float alpha = profile * vAlpha;
	if (alpha < 0.003) discard;

	vec3 tint = uLight + uSunColour * uSunStrength * 0.32 * vScatter;
	gl_FragColor = vec4(clamp(tint, 0.0, 0.96), clamp(alpha, 0.0, 0.65));
}
`;

const snowVertex = /* glsl */ `
attribute vec4 aSeed;
attribute vec4 aParam;

uniform vec3 uOriginNear;
uniform vec3 uOriginFar;
uniform vec3 uFallNearSlow;
uniform vec3 uFallNearFast;
uniform vec3 uFallFarSlow;
uniform vec3 uFallFarFast;
uniform vec3 uVelocity;
uniform vec3 uWind;
uniform vec3 uBoxNear;
uniform vec3 uBoxFar;
uniform float uSnow;
uniform float uTunnel;
uniform float uCanopyDepth;
uniform float uTanHalf;
uniform float uViewHeight;
uniform float uTime;

varying vec2 vUv;
varying float vAlpha;
varying float vBokeh;
varying float vSeed;
varying float vAngle;
varying float vStretch;

void main() {
	vUv = position.xy + 0.5;
	vSeed = aSeed.w;
	float isFar = step(0.55, aSeed.w);
	vec3 boxSize = mix(uBoxNear, uBoxFar, isFar);
	vec3 originFrac = mix(uOriginNear, uOriginFar, isFar);

	float fastBand = step(0.5, aParam.x);
	float phase = aParam.y * 6.2831853;
	vec3 fallFrac = isFar > 0.5
		? mix(uFallFarSlow, uFallFarFast, fastBand)
		: mix(uFallNearSlow, uFallNearFast, fastBand);
	vec3 cell = fract(aSeed.xyz + fallFrac - originFrac) - 0.5;
	vec3 rel = cell * boxSize;

	// Spatially correlated curl-like flutter so neighbouring flakes share gentle gusts.
	float swayX = sin(uTime * 0.95 + rel.y * 0.32 + rel.z * 0.14 + phase * 0.2) * 0.65
		+ sin(uTime * 1.8 + phase) * 0.24;
	float swayZ = cos(uTime * 0.82 + rel.x * 0.28 + rel.y * 0.18 + phase * 0.2) * 0.65
		+ cos(uTime * 1.55 + phase) * 0.22;
	float swayY = sin(uTime * 1.35 + phase) * 0.14;
	rel += vec3(swayX, swayY, swayZ) * (0.45 + 0.55 * isFar);

	// Power-law density culling keeps snow airy rather than a dense polka-dot curtain.
	float isActive = step(aParam.z, 0.1 + 0.9 * uSnow);
	float inCanopy = step(0.01, uCanopyDepth)
		* step(-uCanopyDepth, rel.z)
		* step(rel.z, 2.0)
		* step(rel.y, 2.3);
	float visible = isActive * (1.0 - uTunnel) * (1.0 - inCanopy);

	float dist = length(rel);
	if (visible < 0.5 || dist < 0.35) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		vAlpha = 0.0;
		vBokeh = 0.0;
		vAngle = 0.0;
		vStretch = 1.0;
		return;
	}

	float vFall = mix(0.85, 1.65, aParam.x);
	vec3 vFlake = vec3(
		uWind.x + cos(uTime * 1.4 + phase) * 0.45,
		-vFall,
		uWind.z + sin(uTime * 1.2 + phase) * 0.45
	);
	vec3 vRel = vFlake - uVelocity;
	vec3 viewDir = rel / dist;

	// Build screen-plane billboard basis aligned to projected relative velocity for motion blur.
	vec3 projVel = vRel - viewDir * dot(vRel, viewDir);
	float projSpeed = length(projVel);
	vec3 sideFallback = abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
	vec3 along = projSpeed > 0.05 ? projVel / projSpeed : normalize(cross(viewDir, sideFallback));
	vec3 side = normalize(cross(viewDir, along));

	// Power-law size distribution: many fine flakes, a few larger puffs.
	float sizeBias = pow(aParam.w, 1.5);
	float baseSize = mix(0.038, 0.098, sizeBias) * (1.0 + 0.5 * isFar);

	// Motion-blur elongation scaled by apparent transverse speed.
	float stretch = clamp(1.0 + projSpeed * 0.14, 1.0, 4.2);
	// Near-camera flakes soften into larger, fainter DoF bokeh puffs.
	float bokeh = 1.0 - smoothstep(1.1, 3.6, dist);
	float size = baseSize * (1.0 + 1.25 * bokeh);

	// Keep distant flakes at least ~2.4 px so they read softly without disappearing into noise.
	float pxWorld = (2.0 * dist * uTanHalf) / max(uViewHeight, 1.0);
	float drawnWidth = max(size, pxWorld * 2.4);
	float drawnHeight = max(size * stretch, drawnWidth);
	float thinFade = mix(0.38, 1.0, clamp(size / drawnWidth, 0.0, 1.0));

	// Gentle 3D tumble when slow; align smoothly with travel direction when moving fast.
	float tumble = sin(uTime * (1.6 + aParam.x * 1.3) + phase) * 0.5 + 0.5;
	float speedCalm = smoothstep(2.0, 12.0, projSpeed);
	float aspectSquash = mix(0.68 + 0.32 * tumble, 1.0, speedCalm);
	vAngle = phase + uTime * (0.4 + 0.8 * aParam.x) * (1.0 - speedCalm * 0.8);
	vStretch = stretch;
	vBokeh = bokeh;

	vec3 worldPos = cameraPosition + rel
		+ side * (position.x * drawnWidth * aspectSquash)
		+ along * (position.y * drawnHeight);
	gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);

	float boxEdge = max(abs(cell.x), max(abs(cell.y), abs(cell.z)));
	float edgeFade = 1.0 - smoothstep(0.36, 0.5, boxEdge);
	float nearFade = smoothstep(0.65, 1.55, dist);
	float stretchEnergy = 1.0 / sqrt(stretch);
	float bokehFade = mix(1.0, 0.5, bokeh);
	float layerAlpha = mix(0.88, 0.62, isFar);
	vAlpha = layerAlpha * uSnow * thinFade * edgeFade * nearFade * stretchEnergy * bokehFade * visible;
}
`;

const snowFragment = /* glsl */ `
uniform vec3 uLight;
uniform vec3 uHorizon;
uniform float uNight;

varying vec2 vUv;
varying float vAlpha;
varying float vBokeh;
varying float vSeed;
varying float vAngle;
varying float vStretch;

void main() {
	if (vAlpha < 0.004) discard;
	vec2 p = (vUv - 0.5) * 2.0;
	float r = length(p);
	if (r > 1.0) discard;

	// Irregular soft cotton-flake silhouette using angular harmonics, softening to a bokeh disc up close.
	float ang = atan(p.y, p.x) + vAngle;
	float lobes = 0.84
		+ 0.1 * sin(ang * 3.0 + vSeed * 19.0)
		+ 0.06 * cos(ang * 5.0 - vSeed * 31.0);
	float shapeR = r / mix(lobes, 1.0, vBokeh);
	float sharpFlake = 1.0 - smoothstep(0.28, 0.94, shapeR);
	// Soft bokeh disc with a barely perceptible bright rim.
	float disc = (1.0 - smoothstep(0.55, 1.0, r)) * (0.72 + 0.28 * smoothstep(0.25, 0.72, r));
	float mask = mix(sharpFlake, disc, vBokeh);

	// Blend gently toward the horizon haze for depth integration; avoid clipping to pure white.
	vec3 baseSnow = vec3(0.95, 0.97, 1.0) * max(uLight, vec3(mix(0.55, 0.16, uNight)));
	vec3 snowCol = mix(uHorizon, baseSnow, 0.78);
	float alpha = mask * vAlpha;
	if (alpha < 0.003) discard;
	gl_FragColor = vec4(clamp(snowCol, 0.0, 0.93), clamp(alpha, 0.0, 0.85));
}
`;

function buildField(count: number, seedOffset: number) {
	const random = createRandom(seedOffset);
	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new Float32BufferAttribute(
			[-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
			3,
		),
	);
	geometry.setIndex([0, 1, 2, 0, 2, 3]);

	const seeds = new Float32Array(count * 4);
	const params = new Float32Array(count * 4);
	for (let i = 0; i < count; i++) {
		seeds[i * 4] = random();
		seeds[i * 4 + 1] = random();
		seeds[i * 4 + 2] = random();
		seeds[i * 4 + 3] = random();
		params[i * 4] = random();
		params[i * 4 + 1] = random();
		params[i * 4 + 2] = random();
		params[i * 4 + 3] = random();
	}
	geometry.setAttribute("aSeed", new InstancedBufferAttribute(seeds, 4));
	geometry.setAttribute("aParam", new InstancedBufferAttribute(params, 4));
	geometry.instanceCount = count;
	return geometry;
}

/**
 * World-space 3D rain and snow drawn after the main opaque scene so depth occlusion works against
 * buildings, station canopies, tunnel walls, trees and hills, and viewer velocity tilts streaks and
 * sweeps snow naturally.
 */
export function createPrecipitation() {
	const scene = new Scene();
	const bufSize = new Vector2(1, 1);
	const sharedLight = new Color();
	const sharedHorizon = new Color();
	const sharedSun = new Color();
	const sharedSunDir = new Vector3(0, 1, 0);
	const sharedVelocity = new Vector3();
	const grey = new Color();

	const rainUniforms = {
		uOriginNear: { value: new Vector3() },
		uOriginFar: { value: new Vector3() },
		uFallNearSlow: { value: new Vector3() },
		uFallNearFast: { value: new Vector3() },
		uFallFarSlow: { value: new Vector3() },
		uFallFarFast: { value: new Vector3() },
		uVelocity: { value: sharedVelocity },
		uWind: { value: new Vector3(0.4, 0, -0.25) },
		uBoxNear: { value: RAIN_NEAR.clone() },
		uBoxFar: { value: RAIN_FAR.clone() },
		uSunDir: { value: sharedSunDir },
		uLight: { value: sharedLight },
		uSunColour: { value: sharedSun },
		uSunStrength: { value: 0 },
		uRain: { value: 0 },
		uTunnel: { value: 0 },
		uCanopyDepth: { value: 0 },
		uTanHalf: { value: 0.5 },
		uViewHeight: { value: 720 },
		uTime: { value: 0 },
	};

	const snowUniforms = {
		uOriginNear: { value: new Vector3() },
		uOriginFar: { value: new Vector3() },
		uFallNearSlow: { value: new Vector3() },
		uFallNearFast: { value: new Vector3() },
		uFallFarSlow: { value: new Vector3() },
		uFallFarFast: { value: new Vector3() },
		uVelocity: { value: sharedVelocity },
		uWind: { value: new Vector3(0.35, 0, -0.18) },
		uBoxNear: { value: SNOW_NEAR.clone() },
		uBoxFar: { value: SNOW_FAR.clone() },
		uLight: { value: sharedLight },
		uHorizon: { value: sharedHorizon },
		uNight: { value: 0 },
		uSnow: { value: 0 },
		uTunnel: { value: 0 },
		uCanopyDepth: { value: 0 },
		uTanHalf: { value: 0.5 },
		uViewHeight: { value: 720 },
		uTime: { value: 0 },
	};

	const rainGeometry = buildField(RAIN_COUNT, 0x41a7e1);
	const rainMaterial = new ShaderMaterial({
		uniforms: rainUniforms,
		vertexShader: rainVertex,
		fragmentShader: rainFragment,
		transparent: true,
		blending: NormalBlending,
		depthTest: true,
		depthWrite: false,
	});
	const rainMesh = new Mesh(rainGeometry, rainMaterial);
	rainMesh.frustumCulled = false;
	scene.add(rainMesh);

	const snowGeometry = buildField(SNOW_COUNT, 0x5903f1);
	const snowMaterial = new ShaderMaterial({
		uniforms: snowUniforms,
		vertexShader: snowVertex,
		fragmentShader: snowFragment,
		transparent: true,
		blending: NormalBlending,
		depthTest: true,
		depthWrite: false,
	});
	const snowMesh = new Mesh(snowGeometry, snowMaterial);
	snowMesh.frustumCulled = false;
	scene.add(snowMesh);

	let rainDriftX = 0;
	let rainDriftYSlow = 0;
	let rainDriftYFast = 0;
	let rainDriftZ = 0;
	let snowDriftX = 0;
	let snowDriftYSlow = 0;
	let snowDriftYFast = 0;
	let snowDriftZ = 0;
	let viewHeight = 720;

	return {
		resize(_width: number, height: number, pixels: number) {
			viewHeight = Math.max(1, height * pixels);
		},
		render(
			renderer: WebGLRenderer,
			camera: PerspectiveCamera,
			light: Atmosphere,
			clock: number,
			motion: WeatherMotion,
		) {
			const tunnel = motion.tunnel ?? 0;
			const rainOn = light.rain > 0.01 && tunnel < 0.99;
			const snowOn = light.snow > 0.01 && tunnel < 0.99;
			if (!rainOn && !snowOn) return;

			const time = motion.still ? STILL_CLOCK : clock % 1e4;
			const dt = motion.still ? 0 : Math.min(Math.max(motion.dt, 0), 0.1);

			// Gentle ambient breeze varying slowly over time so stationary views still breathe.
			const breezeX = 0.45 + 0.35 * Math.sin(time * 0.23);
			const breezeZ = -0.2 + 0.28 * Math.cos(time * 0.19);
			rainUniforms.uWind.value.set(breezeX * 0.9, 0, breezeZ * 0.9);
			snowUniforms.uWind.value.set(breezeX * 0.75, 0, breezeZ * 0.65);

			if (motion.still) {
				rainDriftX = breezeX * 0.9 * STILL_CLOCK;
				rainDriftYSlow = -11.6 * STILL_CLOCK;
				rainDriftYFast = -16.4 * STILL_CLOCK;
				rainDriftZ = breezeZ * 0.9 * STILL_CLOCK;
				snowDriftX = breezeX * 0.75 * STILL_CLOCK;
				snowDriftYSlow = -0.92 * STILL_CLOCK;
				snowDriftYFast = -1.52 * STILL_CLOCK;
				snowDriftZ = breezeZ * 0.65 * STILL_CLOCK;
			} else {
				rainDriftX += breezeX * 0.9 * dt;
				rainDriftYSlow -= 11.6 * dt;
				rainDriftYFast -= 16.4 * dt;
				rainDriftZ += breezeZ * 0.9 * dt;
				snowDriftX += breezeX * 0.75 * dt;
				snowDriftYSlow -= 0.92 * dt;
				snowDriftYFast -= 1.52 * dt;
				snowDriftZ += breezeZ * 0.65 * dt;
			}

			const [ox, oy, oz] = motion.origin;
			const [vx, vy, vz] = motion.velocity;
			sharedVelocity.set(vx, vy, vz);
			sharedSunDir.set(...light.sun);
			sharedSun.setRGB(...light.sunColour);
			sharedHorizon.setRGB(...light.horizon);
			const day = 0.38 + 0.62 * (1 - light.night);
			sharedLight
				.setRGB(...light.skyAmbient)
				.multiplyScalar(1.35)
				.lerp(grey.setRGB(day, day, day), 0.42);

			renderer.getDrawingBufferSize(bufSize);
			const actualHeight = Math.max(1, bufSize.y || viewHeight);
			const tanHalf = 1 / Math.max(camera.projectionMatrix.elements[5]!, 1e-3);

			rainMesh.visible = rainOn;
			if (rainOn) {
				rainUniforms.uOriginNear.value.set(
					wrap01(ox, RAIN_NEAR.x),
					wrap01(oy, RAIN_NEAR.y),
					wrap01(oz, RAIN_NEAR.z),
				);
				rainUniforms.uOriginFar.value.set(
					wrap01(ox, RAIN_FAR.x),
					wrap01(oy, RAIN_FAR.y),
					wrap01(oz, RAIN_FAR.z),
				);
				rainUniforms.uFallNearSlow.value.set(
					wrap01(rainDriftX, RAIN_NEAR.x),
					wrap01(rainDriftYSlow, RAIN_NEAR.y),
					wrap01(rainDriftZ, RAIN_NEAR.z),
				);
				rainUniforms.uFallNearFast.value.set(
					wrap01(rainDriftX, RAIN_NEAR.x),
					wrap01(rainDriftYFast, RAIN_NEAR.y),
					wrap01(rainDriftZ, RAIN_NEAR.z),
				);
				rainUniforms.uFallFarSlow.value.set(
					wrap01(rainDriftX, RAIN_FAR.x),
					wrap01(rainDriftYSlow, RAIN_FAR.y),
					wrap01(rainDriftZ, RAIN_FAR.z),
				);
				rainUniforms.uFallFarFast.value.set(
					wrap01(rainDriftX, RAIN_FAR.x),
					wrap01(rainDriftYFast, RAIN_FAR.y),
					wrap01(rainDriftZ, RAIN_FAR.z),
				);
				rainUniforms.uRain.value = light.rain;
				rainUniforms.uTunnel.value = tunnel;
				rainUniforms.uCanopyDepth.value = motion.canopyDepth ?? 0;
				rainUniforms.uSunStrength.value = light.sunStrength;
				rainUniforms.uTanHalf.value = tanHalf;
				rainUniforms.uViewHeight.value = actualHeight;
				rainUniforms.uTime.value = time;
			}

			snowMesh.visible = snowOn;
			if (snowOn) {
				snowUniforms.uOriginNear.value.set(
					wrap01(ox, SNOW_NEAR.x),
					wrap01(oy, SNOW_NEAR.y),
					wrap01(oz, SNOW_NEAR.z),
				);
				snowUniforms.uOriginFar.value.set(
					wrap01(ox, SNOW_FAR.x),
					wrap01(oy, SNOW_FAR.y),
					wrap01(oz, SNOW_FAR.z),
				);
				snowUniforms.uFallNearSlow.value.set(
					wrap01(snowDriftX, SNOW_NEAR.x),
					wrap01(snowDriftYSlow, SNOW_NEAR.y),
					wrap01(snowDriftZ, SNOW_NEAR.z),
				);
				snowUniforms.uFallNearFast.value.set(
					wrap01(snowDriftX, SNOW_NEAR.x),
					wrap01(snowDriftYFast, SNOW_NEAR.y),
					wrap01(snowDriftZ, SNOW_NEAR.z),
				);
				snowUniforms.uFallFarSlow.value.set(
					wrap01(snowDriftX, SNOW_FAR.x),
					wrap01(snowDriftYSlow, SNOW_FAR.y),
					wrap01(snowDriftZ, SNOW_FAR.z),
				);
				snowUniforms.uFallFarFast.value.set(
					wrap01(snowDriftX, SNOW_FAR.x),
					wrap01(snowDriftYFast, SNOW_FAR.y),
					wrap01(snowDriftZ, SNOW_FAR.z),
				);
				snowUniforms.uSnow.value = light.snow;
				snowUniforms.uNight.value = light.night;
				snowUniforms.uTunnel.value = tunnel;
				snowUniforms.uCanopyDepth.value = motion.canopyDepth ?? 0;
				snowUniforms.uTanHalf.value = tanHalf;
				snowUniforms.uViewHeight.value = actualHeight;
				snowUniforms.uTime.value = time;
			}

			renderer.autoClear = false;
			renderer.render(scene, camera);
			renderer.autoClear = true;
		},
		dispose() {
			rainGeometry.dispose();
			rainMaterial.dispose();
			snowGeometry.dispose();
			snowMaterial.dispose();
		},
	};
}
