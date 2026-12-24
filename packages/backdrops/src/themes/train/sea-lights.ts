import {
	AdditiveBlending,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	PlaneGeometry,
	ShaderMaterial,
	type IUniform,
} from "three";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { common } from "../../parts/climate/glsl";
import { LAMP_STRIDE } from "./seamarks";

/** Seconds a lighthouse's lamp takes to turn once, and how far its beam is seen in thick air. */
const TURN = 10;
const REACH = 150;

/**
 * The lamps of ./seamarks.ts from dusk to dawn: a glow round each, that flares up as a lighthouse's beam comes
 * past the window, and the beam itself, seen only where there is haze or rain for it to shine on.
 */
const vertexShader = /* glsl */ `
attribute vec4 aLamp;
/** Its size, and whether this is its glow (0) or its beam (1). */
attribute vec2 aPart;
uniform float uTurned;
uniform float uFlare;
uniform float uThick;
varying vec2 vAt;
varying vec3 vWorld;
varying vec3 vLit;
void main() {
	vec3 lamp = (modelMatrix * vec4(aLamp.xyz, 1.0)).xyz;
	float turned = uTurned + aLamp.x * 0.37;
	vec3 way = vec3(sin(turned), 0.0, cos(turned));
	vec3 toEye = cameraPosition - lamp;
	float past = uFlare >= 0.0 ? uFlare : pow(max(dot(way, normalize(vec3(toEye.x, 0.0, toEye.z))), 0.0), 60.0);
	vec3 world;
	if (aPart.y < 0.5) {
		float wide = (aLamp.w > 0.5 ? 2.6 + 7.0 * past : 4.2) * (1.0 + 1.1 * uThick) * max(aPart.x, 0.5);
		world = lamp + vec3(position.xy * 2.0 * wide, 0.6);
		vAt = position.xy * 2.0;
		vLit = vec3(0.0, aLamp.w > 0.5 ? 0.42 + 0.75 * past : 0.8, 0.0);
	} else {
		float along = position.y + 0.5;
		vec3 aside = normalize(cross(way, toEye));
		world = lamp + way * (along * ${REACH.toFixed(1)}) + aside * (position.x * 2.0 * (0.7 + 7.5 * along));
		vAt = vec2(position.x * 2.0, along);
		vLit = vec3(1.0, 0.22 * uThick * aLamp.w, 0.0);
	}
	vWorld = world;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
const fragmentShader = /* glsl */ `
${common}
uniform float uBurning;
varying vec2 vAt;
varying vec3 vWorld;
varying vec3 vLit;
void main() {
	float bright;
	if (vLit.x < 0.5) {
		float r2 = dot(vAt, vAt);
		if (r2 > 1.0) discard;
		float edge = (1.0 - r2) * (1.0 - r2);
		bright = (exp(-r2 * 34.0) * 1.5 + 0.34 * exp(-r2 * 5.0)) * edge;
	} else {
		float across = max(0.0, 1.0 - vAt.x * vAt.x);
		bright = across * across * pow(clamp(1.0 - vAt.y, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.015, vAt.y);
	}
	bright *= vLit.y * uBurning * exp(-distance(cameraPosition, vWorld) / max(uFogDistance * 1.6, 60.0));
	gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * bright, 1.0);
}
`;

export function createSeaLights(shared: Record<string, IUniform>) {
	const own = {
		uTurned: { value: 0 },
		/** How far a lamp that does not turn is flared up; below 0 it turns. */
		uFlare: { value: -1 },
		uThick: { value: 0 },
		uBurning: { value: 0 },
	};
	const card = new PlaneGeometry(1, 1);
	const material = new ShaderMaterial({
		uniforms: { ...shared, ...own },
		vertexShader,
		fragmentShader,
		transparent: true,
		depthWrite: false,
		blending: AdditiveBlending,
		side: DoubleSide,
	});
	return {
		/** What shines round these lamps, or null for none. */
		place(lamps: Float32Array) {
			if (!lamps.length) return null;
			const at: number[] = [];
			const part: number[] = [];
			for (let i = 0; i < lamps.length; i += LAMP_STRIDE)
				for (const kind of lamps[i + 3]! > 0.5 ? [0, 1] : [0]) {
					at.push(...lamps.subarray(i, i + 4));
					part.push(lamps[i + 4]!, kind);
				}
			const geometry = new InstancedBufferGeometry();
			geometry.setIndex(card.index!.clone());
			geometry.setAttribute("position", card.getAttribute("position").clone());
			geometry.setAttribute(
				"aLamp",
				new InstancedBufferAttribute(new Float32Array(at), 4),
			);
			geometry.setAttribute(
				"aPart",
				new InstancedBufferAttribute(new Float32Array(part), 2),
			);
			geometry.instanceCount = part.length / 2;
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			mesh.renderOrder = 4;
			return mesh;
		},
		/** Before each picture. With `still` they burn without turning. */
		update(
			clock: number,
			{ night, rain, snow, haze }: Atmosphere,
			still: boolean,
		) {
			own.uTurned.value = still ? 0.9 : ((clock % TURN) / TURN) * Math.PI * 2;
			own.uFlare.value = still ? 0.45 : -1;
			own.uThick.value = Math.min(
				1,
				0.12 + 0.75 * Math.max(rain, snow) + 0.9 * haze,
			);
			own.uBurning.value = Math.min(1, Math.max(0, (night - 0.08) / 0.3));
			material.visible = own.uBurning.value > 0;
		},
		dispose() {
			card.dispose();
			material.dispose();
		},
	};
}
