import { skyMapGlsl } from "../../parts/sky/dome";

/** Camera-locked exposures from Cycles. Only the windows transmit the weather pass underneath. */
export const roomVertex = /* glsl */ `
uniform vec2 uCropUV;
varying vec2 vUv;
varying vec2 vScreen;
void main() {
	vScreen = position.xy;
	vUv = 0.5 + 0.5 * position.xy * uCropUV;
	gl_Position = vec4(position.xy, 0.9999, 1.);
}
`;

export const roomFragment = /* glsl */ `
uniform sampler2D uRoomDay;
uniform float uMeasure;
uniform float uTrace;
uniform sampler2D uRoomNight;
uniform float uDay;
uniform float uWarmth;
uniform vec3 uSunDir;
varying vec2 vUv;
void main() {
	vec4 night = texture2D(uRoomNight, vUv);
	// Restore opaque surfaces after AVIF encoding. The bake checks this threshold.
	if (night.a >= 240. / 255.) night.a = 1.;
	vec3 day = texture2D(uRoomDay, vUv).rgb;
	// Tint reflected light on the side of the dome facing the low sun.
	float side = 0.65 + 0.7 * (vUv.x - 0.5) * uSunDir.x;
	vec3 room = mix(night.rgb, day, uDay);
	room *= 1.0 + vec3(0.22, -0.09, -0.32) * uWarmth * side;
	// Cool contrast behind the projector's fine lines even against a bright sky.
	vec2 size = vec2(textureSize(uRoomNight, 0));
	vec2 p = (vUv - .5) * size / size.x;
	float shade = (1. - smoothstep(.042, .1, length(p))) * .62 * uDay;
	float a = night.a + (1. - night.a) * shade;
	vec3 rgb = mix(vec3(.036,.128,.22), room, night.a / max(a, 0.001));
	// The gripper on the left display, then the waveform on the right.
	vec2 mark = (vUv - vec2(.256,.248)) * size / size.x;
	rgb += vec3(.11,.58,.71) * uMeasure * (1.-smoothstep(.0005,.0018,abs(length(mark)-.008)));
	vec2 wave = vUv-vec2(.338+.035*uTrace,.256);
	rgb += vec3(.9,.54,.14)*uTrace*(1.-smoothstep(.0004,.0018,abs(wave.x)))*(1.-smoothstep(.021,.026,abs(wave.y)));
	gl_FragColor = vec4(min(rgb, vec3(.95)), a);
}
`;

/**
 * Marks the opaque room as nearest in the weather pass, so the sky, the city and the precipitation
 * behind it are never shaded. Same opacity test as roomFragment.
 */
export const roomMaskFragment = /* glsl */ `
uniform sampler2D uRoomNight;
varying vec2 vUv;
void main() {
	if (texture2D(uRoomNight, vUv).a < 240. / 255.) discard;
	gl_FragDepth = 0.;
	gl_FragColor = vec4(0.);
}
`;

/**
 * The room's own shape under its picture, for the visions: they paint it anew from its depth
 * (../../parts/vision).
 */
export const solidVertex = /* glsl */ `
varying vec4 vClip;
void main() {
	vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.);
	gl_Position = vClip;
}
`;
export const solidFragment = /* glsl */ `
uniform sampler2D uRoomDay;
uniform sampler2D uRoomNight;
uniform vec2 uCropUV;
uniform float uDay;
varying vec4 vClip;
void main() {
	vec2 uv = .5 + .5 * vClip.xy / vClip.w * uCropUV;
	gl_FragColor = vec4(mix(texture2D(uRoomNight, uv).rgb, texture2D(uRoomDay, uv).rgb, uDay), 1.);
}
`;

/** The original buildings change colour with the sky. Fog hides the farthest blocks first. */
export const cityVertex = /* glsl */ `
varying vec3 vPosition;
varying vec3 vColor;
#ifdef WINDOWS
attribute float _radius;
uniform float uFocalPx;
#endif
void main() {
	vColor = color;
	vPosition = position;
	vec4 eye = modelViewMatrix * vec4(position, 1.);
	gl_Position = projectionMatrix * eye;
	#ifdef WINDOWS
	#ifdef STARS
	gl_PointSize = max(1.6, 2.8 * _radius * uFocalPx / -eye.z);
	#else
	gl_PointSize = max(2., 3.1 * _radius * uFocalPx / -eye.z);
	#endif
	#endif
}
`;
export const cityFragment = /* glsl */ `
uniform float uNight;
uniform float uLit;
uniform float uCloud;
uniform float uHaze;
uniform float uCover;
uniform float uSunStrength;
uniform float uFogDistance;
uniform float uGlassDepth;
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform vec3 uSkyAmbient;
uniform vec3 uFog;
${skyMapGlsl}
varying vec3 vPosition;
varying vec3 vColor;
void main() {
	// Reciprocal view depth converts the glass plane to a fraction of this ray.
	float outdoors = length(vPosition) * max(0., 1. - uGlassDepth * gl_FragCoord.w);
	float fog = 1. - exp(-outdoors * (3. + uHaze * 12.) / uFogDistance);
	vec3 air = skyAt(normalize(vPosition));
	#ifdef STARS
	float star = 1. - smoothstep(.05, .5, length(gl_PointCoord - .5));
	float clear = (1. - uCloud) * (1. - uHaze) * smoothstep(.7, 1., uNight);
	gl_FragColor = vec4(.38 + sqrt(vColor), star * clear);
	#elif defined(WINDOWS)
	vec2 p = abs(gl_PointCoord - .5);
	float mask = 1. - smoothstep(.26, .5, max(p.x * 1.1, p.y));
	float pick = fract(sin(dot(vPosition, vec3(32.1,3.81,13.4))) * 425.9);
	float lit = uNight * (1. - smoothstep(uLit - .06, uLit + .06, pick));
	vec3 warm = sqrt(vColor * 2.9) + .16;
	vec3 reflection = uFog * (.50 + .42 * pick);
	vec3 rgb = mix(reflection, warm, lit);
	gl_FragColor = vec4(mix(rgb, air, fog), mask);
	#else
	vec3 n = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
	float side = max(0., dot(n, uSunDir));
	vec3 day = uSkyAmbient * (.47 + 3. * vColor.b) + uSunColour * side * uSunStrength * .27;
	// Reflected bands of glass on the sunlit storeys.
	float rows = .5 + .5 * cos(vPosition.y * 15.);
	day *= .88 + .15 * rows;
	vec3 rgb = mix(day, sqrt(vColor) * vec3(.9, 1.25, 1.54), uNight);
	rgb = mix(rgb, .85 * uFog + .17, smoothstep(.8, .99, n.y) * uCover);
	gl_FragColor = vec4(mix(rgb, air, fog), 1.);
	#endif
}
`;

/** Real strokes and point clouds from the projection. A slow pulse travels along its links. */
export const projectionVertex = /* glsl */ `
uniform float uClock;
uniform float uTrace;
uniform float uMeasure;
uniform float uFocalPx;
varying vec4 vTint;
#ifdef PARTICLES
attribute float _radius;
#endif
void main() {
	vec4 eye = modelViewMatrix * vec4(position, 1.);
	gl_Position = projectionMatrix * eye;
	float phase = .5 + .5 * cos(6. * position.y + 2. * position.x - 1.8 * uClock);
	float power = max(max(color.r, color.g), color.b);
	vec3 hue = sqrt(color / max(.001, power));
	vec3 rgb = mix(hue, vec3(1.), .12 + .12 * phase);
	float a = (.32 + .65 * sqrt(power)) * (.78 + .22 * phase);
	#ifdef PARTICLES
	float size = 2. * _radius * uFocalPx / -eye.z;
	gl_PointSize = max(1.65, size * 2.35);
	a = clamp(.6 + size, .6, 1.);
	#endif
	float beam = uTrace*(1.-smoothstep(.02,.20,abs(eye.y-.34-.86*uTrace)));
	vTint = vec4(mix(rgb,vec3(1.,.87,.48),.6*beam)+.15*uMeasure, min(1.,a+.5*beam));
}
`;
export const projectionFragment = /* glsl */ `
varying vec4 vTint;
/** The one colour it has in a vision, and 1; 0 for its own colours. */
uniform vec4 uOneColour;
void main() {
	vec4 tint = vTint;
	if (uOneColour.a > 0.) tint.rgb = uOneColour.rgb * max(max(tint.r, tint.g), tint.b);
	#ifdef PARTICLES
	float r = length(gl_PointCoord - .5);
	tint.a *= 1. - smoothstep(.08, .235, r) + .24 * (1. - smoothstep(.12, .5, r));
	#endif
	gl_FragColor = tint;
}
`;

// Pivot the end effector around the elbow. The small blend region is inside
// the joint housing, and lets the cable follow the same arc as the links.
export const armVertex = /* glsl */ `
uniform float uMeasure;
varying vec3 vPosition;
varying vec3 vPaint;
void main() {
	vec3 p=position;
	vec2 pivot=vec2(-.09,.32);
	float theta=(1.-uMeasure)*.33*smoothstep(.09,.16,-p.x);
	float c=cos(theta),s=sin(theta);
	p.xy=pivot+mat2(c,-s,s,c)*(p.xy-pivot);
	vec4 eye=modelViewMatrix*vec4(p,1.);
	vPosition=eye.xyz;
	vPaint=color;
	gl_Position=projectionMatrix*eye;
}
`;
export const armFragment = /* glsl */ `
uniform float uDay;
uniform float uMeasure;
varying vec3 vPosition;
varying vec3 vPaint;
void main(){
	vec3 n=cross(dFdx(vPosition),dFdy(vPosition));
	n/=max(length(n),.00000001);
	float light=.58+.55*max(0.,dot(n,vec3(-.46,.73,.48)));
	vec3 paint=sqrt(vPaint)*light*mix(vec3(1.,.97,.92),vec3(1.07),uDay);
	paint+=vec3(.04,.51,.79)*uMeasure*smoothstep(.04,.065,vPaint.b-vPaint.r);
	gl_FragColor=vec4(min(paint,vec3(1.)),1.);
}
`;
