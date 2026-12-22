import {
	Color,
	DynamicDrawUsage,
	Float32BufferAttribute,
	FramebufferTexture,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	Mesh,
	NormalBlending,
	OrthographicCamera,
	RGBAFormat,
	Scene,
	ShaderMaterial,
	Vector2,
	type WebGLRenderer,
} from "three";
import { createRandom } from "../backdrop-gl";
import type { WeatherMotion } from "./precipitation";
import type { Atmosphere } from "../climate/atmosphere";

export const MAX_DROPS = 180;
export const MAX_TRAILS = 520;
export const MAX_GLASS_INSTANCES = MAX_DROPS + MAX_TRAILS;

export type GlassDropParams = {
	/** 0..1 rain intensity. */
	rain: number;
	/** Train speed in m/s (cruise ~22, stopped 0). */
	speed: number;
	/** 0..1 overhead shelter (station canopy or tunnel) stopping new drops from landing. */
	shelter: number;
	/** Viewport width / height. */
	aspect: number;
	/** Static reduced-motion mode. */
	still: boolean;
};

export type GlassDrop = {
	x: number;
	y: number;
	r: number;
	vx: number;
	vy: number;
	stick: number;
	phase: number;
	age: number;
	life: number;
	trailDist: number;
	dirX: number;
	dirY: number;
	seed: number;
};

export type TrailDrop = {
	x: number;
	y: number;
	r: number;
	age: number;
	life: number;
	seed: number;
	alpha: number;
};

const massOf = (r: number) => (r / 0.015) ** 3;
const areaOf = (r: number) => (r / 0.015) ** 2;

function mergeDrops(drops: GlassDrop[]) {
	for (let i = 0; i < drops.length; i++) {
		const a = drops[i]!;
		for (let j = drops.length - 1; j > i; j--) {
			const b = drops[j]!;
			const dx = a.x - b.x;
			const dy = a.y - b.y;
			const limit = (a.r + b.r) * 0.78;
			if (dx * dx + dy * dy < limit * limit) {
				const mA = a.r * a.r;
				const mB = b.r * b.r;
				const mTot = mA + mB;
				a.x = (a.x * mA + b.x * mB) / mTot;
				a.y = (a.y * mA + b.y * mB) / mTot;
				a.vx = Math.min(0, (a.vx * mA + b.vx * mB) / mTot);
				a.vy = (a.vy * mA + b.vy * mB) / mTot;
				a.r = Math.min(0.017, Math.sqrt(mTot));
				drops.splice(j, 1);
			}
		}
	}
}

function updateTrails(
	trails: TrailDrop[],
	drops: GlassDrop[],
	dt: number,
	supply: number,
) {
	for (let i = trails.length - 1; i >= 0; i--) {
		const tr = trails[i]!;
		tr.age += dt * (supply < 0.05 ? 2.4 : 1.0);
		if (tr.age >= tr.life) {
			trails.splice(i, 1);
			continue;
		}
		let absorbed = false;
		for (let j = 0; j < drops.length; j++) {
			const d = drops[j]!;
			const dx = tr.x - d.x;
			const dy = tr.y - d.y;
			const reach = d.r * 0.92;
			if (dx * dx + dy * dy < reach * reach && Math.hypot(d.vx, d.vy) > 0.03) {
				d.r = Math.min(0.017, Math.sqrt(d.r * d.r + tr.r * tr.r * 0.45));
				absorbed = true;
				break;
			}
		}
		if (absorbed) trails.splice(i, 1);
	}
}

function packGlassBuffers(
	drops: GlassDrop[],
	trails: TrailDrop[],
	params: GlassDropParams,
	simTime: number,
	aDrop: Float32Array,
	aFlow: Float32Array,
	aMeta: Float32Array,
) {
	const speedRatio = Math.min(1.25, Math.max(0, params.speed) / 22);
	const wind = Math.pow(speedRatio, 1.55);
	let idx = 0;
	for (let i = 0; i < trails.length && idx < MAX_GLASS_INSTANCES; i++) {
		const tr = trails[i]!;
		const fade = 1 - Math.max(0, (tr.age / tr.life - 0.55) / 0.45);
		const r = tr.r * (0.55 + 0.45 * fade);
		aDrop[idx * 4] = tr.x;
		aDrop[idx * 4 + 1] = tr.y;
		aDrop[idx * 4 + 2] = r;
		aDrop[idx * 4 + 3] = 1.0 + 0.14 * wind;
		aFlow[idx * 4] = wind > 0.25 ? -0.96 : 0;
		aFlow[idx * 4 + 1] = wind > 0.25 ? -0.28 : -1;
		aFlow[idx * 4 + 2] = 0;
		aFlow[idx * 4 + 3] = tr.alpha * fade;
		aMeta[idx * 4] = tr.seed;
		aMeta[idx * 4 + 1] = 1;
		aMeta[idx * 4 + 2] = params.rain;
		aMeta[idx * 4 + 3] = 0;
		idx++;
	}
	for (let i = 0; i < drops.length && idx < MAX_GLASS_INSTANCES; i++) {
		const d = drops[i]!;
		const sp = Math.hypot(d.vx, d.vy);
		const stretch = 1.06 + Math.min(1.15, sp * 1.6 + wind * 0.22);
		const wobble =
			(sp > 0.01 ? 0.08 : 0.16 * wind) *
			Math.sin(simTime * (14 + 10 * speedRatio) + d.phase);
		const appear = Math.min(1, d.age / 0.25);
		aDrop[idx * 4] = d.x;
		aDrop[idx * 4 + 1] = d.y;
		aDrop[idx * 4 + 2] = d.r * (0.4 + 0.6 * appear);
		aDrop[idx * 4 + 3] = stretch;
		aFlow[idx * 4] = d.dirX;
		aFlow[idx * 4 + 1] = d.dirY;
		aFlow[idx * 4 + 2] = wobble;
		aFlow[idx * 4 + 3] = 0.92 * appear;
		aMeta[idx * 4] = d.seed;
		aMeta[idx * 4 + 1] = 0;
		aMeta[idx * 4 + 2] = params.rain;
		aMeta[idx * 4 + 3] = sp;
		idx++;
	}
	return idx;
}

/**
 * Pure dt-integrated physics simulation of raindrops on a moving train window.
 * Coordinates are height-normalized: x in [-aspect/2, aspect/2] (+x is forward/right),
 * y in [-0.5, 0.5] (-y is down). Drops never reverse toward +x when braking.
 */
export function createGlassDropField(seed = 0x91e10d) {
	let random = createRandom(seed);
	const drops: GlassDrop[] = [];
	const trails: TrailDrop[] = [];
	let spawnDebt = 0;
	let mistDebt = 0;
	let simTime = 0;
	let stillSupply: number | undefined;

	const aDrop = new Float32Array(MAX_GLASS_INSTANCES * 4);
	const aFlow = new Float32Array(MAX_GLASS_INSTANCES * 4);
	const aMeta = new Float32Array(MAX_GLASS_INSTANCES * 4);
	let instanceCount = 0;

	function spawnDrop(
		aspect: number,
		fromEdge: boolean,
		speedRatio: number,
		rain: number,
	) {
		if (drops.length >= MAX_DROPS) return;
		const halfW = aspect * 0.5;
		const x = fromEdge
			? halfW + random() * 0.04
			: (random() - 0.5) * (aspect + 0.06);
		const y = fromEdge ? (random() - 0.42) * 1.04 : (random() - 0.5) * 1.04;
		const big = random() < 0.28 + 0.14 * rain;
		const r = big ? 0.009 + random() * 0.0065 : 0.0045 + random() * 0.0045;
		const initVx = fromEdge ? -(0.12 + 0.34 * speedRatio) : -0.02 * speedRatio;
		drops.push({
			x,
			y,
			r,
			vx: initVx,
			vy: -0.01 - random() * 0.02,
			stick: 0.18 + random() * 0.46,
			phase: random() * Math.PI * 2,
			age: 0,
			life: 7 + random() * 14,
			trailDist: 0,
			dirX: speedRatio > 0.25 ? -0.96 : 0,
			dirY: speedRatio > 0.25 ? -0.28 : -1,
			seed: random(),
		});
	}

	function spawnMist(aspect: number, rain: number) {
		if (trails.length >= MAX_TRAILS) return;
		const halfW = aspect * 0.5;
		trails.push({
			x: (random() - 0.5) * halfW * 2,
			y: (random() - 0.5) * 1.02,
			r: 0.0022 + random() * (0.0024 + 0.0014 * rain),
			age: 0,
			life: 4.5 + random() * 9.5,
			seed: random(),
			alpha: 0.52 + random() * 0.32,
		});
	}

	function addTrail(x: number, y: number, r: number, seedVal: number) {
		if (trails.length >= MAX_TRAILS) {
			// Replace the oldest trail bead so active runners always leave fresh wakes.
			trails.shift();
		}
		trails.push({
			x,
			y,
			r,
			age: 0,
			life: 2.4 + random() * 4.2,
			seed: seedVal,
			alpha: 0.72 + random() * 0.24,
		});
	}

	function integrate(dt: number, params: GlassDropParams) {
		const rain = Math.min(1, Math.max(0, params.rain));
		const speed = Math.max(0, params.speed);
		const shelter = Math.min(1, Math.max(0, params.shelter));
		const aspect = Math.max(0.4, params.aspect);
		const halfW = aspect * 0.5;
		const supply = rain * (1 - shelter);
		const speedRatio = Math.min(1.3, speed / 22);
		const wind = Math.pow(speedRatio, 1.55);

		simTime += dt;

		// Incoming rain strikes the glass and collects faster along the windward edge when moving.
		if (supply > 0.005) {
			spawnDebt += dt * (8 + 26 * supply) * (0.65 + 0.55 * speedRatio);
			while (spawnDebt >= 1) {
				spawnDebt -= 1;
				spawnDrop(
					aspect,
					speedRatio > 0.25 && random() < 0.38,
					speedRatio,
					rain,
				);
			}
			mistDebt += dt * (24 + 48 * supply);
			while (mistDebt >= 1) {
				mistDebt -= 1;
				spawnMist(aspect, rain);
			}
		}

		// Update active drops with stick-slip surface tension, airflow drag and gravity.
		const marginX = halfW + 0.08;
		const marginY = 0.58;
		for (let i = drops.length - 1; i >= 0; i--) {
			const d = drops[i]!;
			d.age += dt;
			if (supply > 0.005 && d.r < 0.0165) {
				d.r += dt * 0.00055 * supply * (0.6 + 0.8 * d.seed);
			}

			const mass = Math.max(0.12, massOf(d.r));
			const area = Math.max(0.12, areaOf(d.r));
			const gust =
				0.22 *
				Math.sin(simTime * 3.1 + d.phase + d.y * 5.2) *
				Math.min(1, speedRatio);
			// Gravity pulls straight down; train airflow pushes strongly right-to-left (-x).
			const fx = -1.65 * wind * area * (1 + gust);
			const fy = -0.34 * mass;
			const forceMag = Math.hypot(fx, fy);

			const moving = Math.hypot(d.vx, d.vy) > 0.015;
			const threshold = d.stick * (moving ? 0.38 : 1.0);

			if (forceMag > threshold || moving) {
				// Viscous drag scales with drop perimeter; larger drops slip faster.
				const accelX = fx / mass;
				const accelY = fy / mass;
				// Slight cross-stream meander when sliding under wind or gravity.
				const meander =
					(moving ? 0.14 : 0.04) *
					Math.sin(simTime * (4.5 + 3 * speedRatio) + d.phase) *
					Math.min(1, forceMag);
				d.vx += accelX * dt * 1.15;
				d.vy += (accelY + meander * (0.35 + 0.65 * (1 - wind))) * dt * 1.1;

				const damping = Math.exp(-dt * (2.6 + (1 - wind) * 1.2));
				d.vx *= damping;
				d.vy *= damping;

				// Never reverse forward (+x) when decelerating.
				if (d.vx > 0) d.vx = 0;

				// Clamp extreme speeds to keep motion readable and coherent across frames.
				const sp = Math.hypot(d.vx, d.vy);
				const maxSp = 0.24 + 0.68 * wind;
				if (sp > maxSp) {
					const s = maxSp / sp;
					d.vx *= s;
					d.vy *= s;
				}
			} else {
				d.vx *= Math.exp(-dt * 12);
				d.vy *= Math.exp(-dt * 12);
				if (d.vx > 0) d.vx = 0;
			}

			const dx = d.vx * dt;
			const dy = d.vy * dt;
			d.x += dx;
			d.y += dy;

			const stepDist = Math.hypot(dx, dy);
			const speedNow = Math.hypot(d.vx, d.vy);
			if (speedNow > 0.018) {
				const tx = d.vx / speedNow;
				const ty = d.vy / speedNow;
				const blend = 1 - Math.exp(-dt * 14);
				d.dirX += (tx - d.dirX) * blend;
				d.dirY += (ty - d.dirY) * blend;
				const dl = Math.hypot(d.dirX, d.dirY) || 1;
				d.dirX /= dl;
				d.dirY /= dl;
			} else {
				// Settling drop gently aligns with the prevailing wind+gravity force vector.
				const fLen = Math.max(forceMag, 1e-4);
				const blend = 1 - Math.exp(-dt * 6);
				d.dirX += (fx / fLen - d.dirX) * blend;
				d.dirY += (fy / fLen - d.dirY) * blend;
				const dl = Math.hypot(d.dirX, d.dirY) || 1;
				d.dirX /= dl;
				d.dirY /= dl;
			}

			// Shed trailing micro-beads behind moving drops and slightly deplete the runner.
			if (stepDist > 0 && speedNow > 0.035 && d.r > 0.0068) {
				d.trailDist += stepDist;
				const spacing = 0.016 + d.r * 1.15;
				if (d.trailDist >= spacing) {
					d.trailDist = 0;
					const jitter = (random() - 0.5) * d.r * 0.45;
					addTrail(
						d.x - d.dirX * d.r * 0.9 - d.dirY * jitter,
						d.y - d.dirY * d.r * 0.9 + d.dirX * jitter,
						d.r * (0.28 + random() * 0.18),
						random(),
					);
					if (supply < 0.15) d.r -= 0.00018;
				}
			}

			// Gently evaporate stuck drops when sheltered or dry.
			if (supply < 0.05) {
				d.r -= dt * (0.0008 + 0.0006 * wind);
			}

			if (
				d.r < 0.0032 ||
				d.x < -marginX ||
				d.x > marginX + 0.05 ||
				d.y < -marginY ||
				d.y > marginY ||
				(d.age > d.life && supply < 0.05)
			) {
				drops.splice(i, 1);
			}
		}

		mergeDrops(drops);
		updateTrails(trails, drops, dt, supply);
	}

	return {
		step(dt: number, params: GlassDropParams) {
			if (params.still) {
				// In a still picture there is no later frame for the old rain to dry up.
				const supply = params.rain * (1 - params.shelter);
				if (supply !== stillSupply) {
					stillSupply = supply;
					drops.length = trails.length = 0;
					spawnDebt = mistDebt = simTime = 0;
					random = createRandom(seed);
					if (supply > 0.01) {
						for (let k = 0; k < 120; k++) integrate(0.05, params);
					}
				}
				instanceCount = packGlassBuffers(
					drops,
					trails,
					params,
					simTime,
					aDrop,
					aFlow,
					aMeta,
				);
				return instanceCount;
			}
			stillSupply = undefined;
			const clamped = Math.min(Math.max(dt, 0), 0.1);
			if (clamped > 0) integrate(clamped, params);
			instanceCount = packGlassBuffers(
				drops,
				trails,
				params,
				simTime,
				aDrop,
				aFlow,
				aMeta,
			);
			return instanceCount;
		},
		get drops(): readonly GlassDrop[] {
			return drops;
		},
		get trails(): readonly TrailDrop[] {
			return trails;
		},
		get count() {
			return instanceCount;
		},
		buffers: { aDrop, aFlow, aMeta },
	};
}

const dropVertex = /* glsl */ `
attribute vec4 aDrop;
attribute vec4 aFlow;
attribute vec4 aMeta;

uniform float uAspect;

varying vec2 vLocal;
varying vec2 vScreenUv;
varying vec2 vDir;
varying float vRadius;
varying float vStretch;
varying float vAlpha;
varying float vSeed;
varying float vIsTrail;

void main() {
	float r = aDrop.z;
	float stretch = aDrop.w;
	vec2 dir = normalize(aFlow.xy + vec2(1e-5, 0.0));
	vec2 perp = vec2(-dir.y, dir.x);

	// Local quad spans [-1, 1]; elongate along travel axis (head at +x, tail at -x).
	vec2 q = position.xy * 2.0;
	vec2 scaled = vec2(q.x * r * stretch, q.y * r * (1.0 + aFlow.z * 0.25));
	// Shift slightly backward so the rounded leading tip stays anchored at drop center.
	scaled.x -= r * (stretch - 1.0) * 0.22;

	vec2 pos = aDrop.xy + dir * scaled.x + perp * scaled.y;
	vec2 ndc = vec2(pos.x / max(uAspect * 0.5, 0.2), pos.y * 2.0);
	gl_Position = vec4(ndc, 0.0, 1.0);

	vLocal = q;
	vScreenUv = ndc * 0.5 + 0.5;
	vDir = dir;
	vRadius = r;
	vStretch = stretch;
	vAlpha = aFlow.w;
	vSeed = aMeta.x;
	vIsTrail = aMeta.y;
}
`;

const dropFragment = /* glsl */ `
uniform sampler2D uBackdrop;
uniform vec3 uSky;
uniform vec3 uLight;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform float uAspect;

varying vec2 vLocal;
varying vec2 vScreenUv;
varying vec2 vDir;
varying float vRadius;
varying float vStretch;
varying float vAlpha;
varying float vSeed;
varying float vIsTrail;

void main() {
	// Organic teardrop profile: fuller rounded leading head (+x), gently tapering tail (-x).
	vec2 p = vLocal;
	float headBias = smoothstep(-1.0, 0.9, p.x);
	float taper = mix(mix(0.58, 0.88, 1.0 - min(1.0, (vStretch - 1.0) * 0.8)), 1.0, headBias);
	float ang = atan(p.y, p.x);
	float edgeWobble = 1.0 + (0.045 * sin(ang * 3.0 + vSeed * 21.0) + 0.025 * cos(ang * 5.0 - vSeed * 13.0)) * (1.0 - vIsTrail * 0.5);
	vec2 shaped = vec2(p.x, p.y / max(taper, 0.35)) / edgeWobble;
	float r = length(shaped);
	if (r > 1.02) discard;

	float edgeAA = max(fwidth(r), 0.025);
	float mask = 1.0 - smoothstep(0.95 - edgeAA, 1.0, r);
	if (mask < 0.01) discard;

	// Analytical dome surface normal rotated back into screen coordinates.
	float z = sqrt(max(0.0, 1.0 - r * r));
	vec2 perp = vec2(-vDir.y, vDir.x);
	vec2 nScreen = vDir * shaped.x + perp * shaped.y;
	vec3 n = normalize(vec3(nScreen * (0.95 + 0.35 * (1.0 - z)), max(z, 0.08)));

	// Real background refraction: convex lens bends and slightly inverts the scene behind the drop.
	float refractAmt = clamp(vRadius * (1.85 - 0.55 * vIsTrail), 0.008, 0.042);
	vec2 uvOffset = -n.xy * refractAmt * vec2(1.0 / max(uAspect, 0.5), 1.0);
	vec2 refrUv = clamp(vScreenUv + uvOffset, vec2(0.002), vec2(0.998));
	// Tiny chromatic dispersion across the curved rim for crisp glass realism without rainbow fringing.
	vec3 refracted;
	refracted.r = texture2D(uBackdrop, clamp(refrUv + uvOffset * 0.015, vec2(0.002), vec2(0.998))).r;
	refracted.g = texture2D(uBackdrop, refrUv).g;
	refracted.b = texture2D(uBackdrop, clamp(refrUv - uvOffset * 0.015, vec2(0.002), vec2(0.998))).b;

	// Subtle contact shadow and rim darkening where glass meets the meniscus.
	float rim = smoothstep(0.62, 0.98, r);
	float bottomBias = smoothstep(0.25, -0.8, nScreen.y);
	vec3 col = refracted * (1.0 - 0.28 * rim * (0.65 + 0.35 * bottomBias));

	// Fresnel reflection of the sky over the wet surface.
	float fresnel = pow(1.0 - max(n.z, 0.0), 3.0);
	col = mix(col, uSky * 0.92, fresnel * 0.38);

	// Soft upper-left primary glint plus a tiny opposite caustic bounce.
	vec3 lightDir = normalize(vec3(-0.38, 0.56, 0.74));
	float spec = pow(max(dot(reflect(vec3(0.0, 0.0, -1.0), n), lightDir), 0.0), 26.0);
	float glint = smoothstep(0.18, 0.95, spec) * (0.38 + 0.24 * uSunStrength);
	float caustic = smoothstep(0.45, 0.92, r) * smoothstep(-0.15, -0.85, nScreen.y) * 0.14;
	col += mix(uLight, uSunColour, 0.25) * (glint + caustic * (1.0 - vIsTrail * 0.5));

	gl_FragColor = vec4(clamp(col, 0.0, 0.95), mask * vAlpha);
}
`;

/**
 * Raindrops clinging to and racing across the train window glass, refracting the rendered scene
 * through a lazily allocated FramebufferTexture (freed automatically when the glass dries).
 */
export function createGlassDrops(renderer: WebGLRenderer) {
	const field = createGlassDropField();
	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
	const bufSize = new Vector2(1, 1);

	const geometry = new InstancedBufferGeometry();
	geometry.setAttribute(
		"position",
		new Float32BufferAttribute(
			[-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0],
			3,
		),
	);
	geometry.setIndex([0, 1, 2, 0, 2, 3]);

	const dropAttr = new InstancedBufferAttribute(field.buffers.aDrop, 4);
	const flowAttr = new InstancedBufferAttribute(field.buffers.aFlow, 4);
	const metaAttr = new InstancedBufferAttribute(field.buffers.aMeta, 4);
	dropAttr.setUsage(DynamicDrawUsage);
	flowAttr.setUsage(DynamicDrawUsage);
	metaAttr.setUsage(DynamicDrawUsage);
	geometry.setAttribute("aDrop", dropAttr);
	geometry.setAttribute("aFlow", flowAttr);
	geometry.setAttribute("aMeta", metaAttr);
	geometry.instanceCount = 0;

	let backdrop: FramebufferTexture | undefined;
	let backdropW = 0;
	let backdropH = 0;

	const uniforms = {
		uBackdrop: { value: null as FramebufferTexture | null },
		uSky: { value: new Color() },
		uLight: { value: new Color() },
		uSunColour: { value: new Color() },
		uSunStrength: { value: 0 },
		uAspect: { value: 1 },
	};

	const material = new ShaderMaterial({
		uniforms,
		vertexShader: dropVertex,
		fragmentShader: dropFragment,
		transparent: true,
		blending: NormalBlending,
		depthTest: false,
		depthWrite: false,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	scene.add(mesh);

	const grey = new Color();
	let aspect = 1;

	function ensureBackdrop() {
		renderer.getDrawingBufferSize(bufSize);
		const w = Math.max(1, Math.floor(bufSize.x));
		const h = Math.max(1, Math.floor(bufSize.y));
		if (backdrop && backdropW === w && backdropH === h) return backdrop;
		backdrop?.dispose();
		backdrop = new FramebufferTexture(w, h);
		backdrop.format = RGBAFormat;
		backdrop.minFilter = LinearFilter;
		backdrop.magFilter = LinearFilter;
		backdrop.generateMipmaps = false;
		backdropW = w;
		backdropH = h;
		uniforms.uBackdrop.value = backdrop;
		return backdrop;
	}

	function releaseBackdrop() {
		if (!backdrop) return;
		backdrop.dispose();
		backdrop = undefined;
		backdropW = 0;
		backdropH = 0;
		uniforms.uBackdrop.value = null;
	}

	return {
		resize(width: number, height: number) {
			aspect = width / Math.max(1, height);
			uniforms.uAspect.value = aspect;
		},
		/** True while drops remain on the glass or rain is actively hitting it. */
		get active() {
			return field.count > 0;
		},
		render(light: Atmosphere, motion: WeatherMotion) {
			const count = field.step(motion.dt, {
				rain: light.rain,
				speed: motion.speed,
				shelter: motion.shelter ?? 0,
				aspect,
				still: motion.still,
			});
			if (count === 0) {
				if (light.rain < 0.01) releaseBackdrop();
				return;
			}
			const tex = ensureBackdrop();
			renderer.copyFramebufferToTexture(tex);

			dropAttr.needsUpdate = true;
			flowAttr.needsUpdate = true;
			metaAttr.needsUpdate = true;
			geometry.instanceCount = count;

			const day = 0.35 + 0.65 * (1 - light.night);
			uniforms.uSky.value.setRGB(...light.horizon);
			uniforms.uLight.value
				.setRGB(...light.skyAmbient)
				.multiplyScalar(1.3)
				.lerp(grey.setRGB(day, day, day), 0.35);
			uniforms.uSunColour.value.setRGB(...light.sunColour);
			uniforms.uSunStrength.value = light.sunStrength;
			uniforms.uAspect.value = aspect;

			renderer.autoClear = false;
			renderer.render(scene, camera);
			renderer.autoClear = true;
		},
		dispose() {
			releaseBackdrop();
			geometry.dispose();
			material.dispose();
		},
	};
}
