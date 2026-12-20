/** Camera-locked exposures from Cycles. Only the windows transmit the weather pass underneath. */
export const roomVertex = /* glsl */ `
uniform vec2 uCropUV;
varying vec2 vUv;
void main() {
	vUv = 0.5 + 0.5 * position.xy * uCropUV;
	gl_Position = vec4(position.xy, 0., 1.);
}
`;

export const roomFragment = /* glsl */ `
uniform sampler2D uRoomDay;
uniform sampler2D uRoomNight;
uniform float uDay;
uniform float uWarmth;
uniform vec3 uSunDir;
varying vec2 vUv;
void main() {
	vec4 night = texture2D(uRoomNight, vUv);
	vec3 day = texture2D(uRoomDay, vUv).rgb;
	// Tint reflected light on the side of the dome facing the low sun.
	float side = 0.65 + 0.7 * (vUv.x - 0.5) * uSunDir.x;
	vec3 room = mix(night.rgb, day, uDay);
	room *= 1.0 + vec3(0.22, -0.09, -0.32) * uWarmth * side;
	// Cool contrast behind the projector's fine lines even against a bright sky.
	vec2 p = (vUv - vec2(.5246, .571)) * vec2(1.778, 1.);
	float shade = (1. - smoothstep(.08, .19, length(p))) * .62 * uDay;
	float a = night.a + (1. - night.a) * shade;
	vec3 rgb = mix(vec3(.036,.128,.22), room, night.a / max(a, 0.001));
	gl_FragColor = vec4(min(rgb, vec3(.95)), a);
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
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform vec3 uSkyAmbient;
uniform vec3 uFog;
varying vec3 vPosition;
varying vec3 vColor;
void main() {
	float distance = length(vPosition);
	float fog = 1. - exp(-distance * (3. + uHaze * 12.) / uFogDistance);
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
	gl_FragColor = vec4(mix(rgb, uFog, fog), mask);
	#else
	vec3 n = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
	float side = max(0., dot(n, uSunDir));
	vec3 day = uSkyAmbient * (.47 + 3. * vColor.b) + uSunColour * side * uSunStrength * .27;
	// Reflected bands of glass on the sunlit storeys.
	float rows = .5 + .5 * cos(vPosition.y * 15.);
	day *= .88 + .15 * rows;
	vec3 rgb = mix(day, sqrt(vColor) * vec3(.9, 1.25, 1.54), uNight);
	rgb = mix(rgb, .85 * uFog + .17, smoothstep(.8, .99, n.y) * uCover);
	gl_FragColor = vec4(mix(rgb, uFog, fog), 1.);
	#endif
}
`;

/** Real strokes and point clouds from the projection. A slow pulse travels along its links. */
export const projectionVertex = /* glsl */ `
uniform float uClock;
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
	vTint = vec4(rgb, a);
}
`;
export const projectionFragment = /* glsl */ `
varying vec4 vTint;
void main() {
	vec4 tint = vTint;
	#ifdef PARTICLES
	float r = length(gl_PointCoord - .5);
	tint.a *= 1. - smoothstep(.08, .235, r) + .24 * (1. - smoothstep(.12, .5, r));
	#endif
	gl_FragColor = tint;
}
`;
