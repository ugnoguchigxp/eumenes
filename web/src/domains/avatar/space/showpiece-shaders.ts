/**
 * The showpieces of the voyage — a black hole, a spiral galaxy and the Butterfly nebula — after
 * the user's VOID observatory (VOID-v4, `cosmic-renderer.js` and `phenomena.js`). Each is worked
 * out in three dimensions from a camera that circles it, into a square picture of its own; the
 * picture is then laid on the sky with VOID's bloom (see `showpiece.ts`).
 *
 * Changed from VOID: the scene number became the kind of program and a `roll` uniform, the
 * picture has no offset, the companion star of the black hole's scene is left out, and the
 * starfield the hole bends is shown only close round it, where the bending is seen (beyond that
 * the voyage's own stars show).
 */

/** The square the picture fills, from corner to corner, for a pass worked out pixel by pixel. */
export const pictureVertex = `
attribute vec2 corner;
varying vec2 vUV;
void main() {
	vUV = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

const common = `precision highp float;
varying vec2 vUV;
uniform vec2 resolution;
uniform float time;
uniform float inclination;
uniform float azimuth;
uniform float magnification;
uniform float roll;
uniform sampler2D sky;
const float PI = 3.14159265359;
float hash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
			mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
			mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
		f.z);
}
float fbm(vec3 p) {
	return 0.53 * noise(p) + 0.27 * noise(p * 2.03 + 7.0)
		+ 0.13 * noise(p * 4.07 + 19.0) + 0.07 * noise(p * 8.13 + 37.0);
}
vec3 camera(float d) {
	return vec3(sin(azimuth) * cos(inclination), sin(inclination), cos(azimuth) * cos(inclination)) * d;
}
vec2 screen() {
	return (gl_FragCoord.xy - 0.5 * resolution) / resolution.y;
}
vec3 ray(vec3 ro) {
	vec2 uv = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * screen();
	vec3 forward = normalize(-ro);
	vec3 right = normalize(cross(forward, vec3(0, 1, 0)));
	vec3 up = cross(right, forward);
	return normalize(forward + (uv.x * right + uv.y * up) * 1.6 / magnification);
}
vec3 mapColor(vec3 c) {
	return pow(vec3(1.0) - exp(-max(c, vec3(0.0))), vec3(0.88));
}
vec4 outputLight(vec3 c, float opaque) {
	vec3 color = mapColor(c);
	float alpha = max(opaque, clamp(max(color.r, max(color.g, color.b)) * 1.1, 0.0, 1.0));
	return vec4(color / max(alpha, 0.001), alpha);
}
`;

/**
 * A black hole: the rays are bent round it step by step (the central null-geodesic potential),
 * so the thin hot disc shows its far side as arcs over and under the shadow, brighter on the
 * side that comes towards the viewer.
 */
export const blackHoleFragment = `${common}
vec3 disk(vec3 p, vec3 rd) {
	float radius = length(p.xz);
	if (radius < 3.02 || radius > 9.6) return vec3(0.0);
	float phi = atan(p.z, p.x);
	float orbit = time * 3.2 / pow(radius, 1.5);
	float a = phi + orbit;
	vec3 turbulent = vec3(cos(a) * radius * 2.4, sin(a) * radius * 2.4, radius * 3.0);
	float n = fbm(turbulent);
	float filaments = fbm(vec3(cos(a) * 35.0, sin(a) * 35.0, radius * 26.0));
	float streaks = noise(vec3(cos(a) * 11.0, sin(a) * 11.0, radius * 37.0));
	float darkLanes = smoothstep(0.26, 0.64, filaments * 0.7 + streaks * 0.3);
	float taper = smoothstep(3.02, 3.22, radius) * smoothstep(9.6, 7.1, radius);
	float heat = pow(3.15 / radius, 1.8);
	float radiation = (0.10 + 2.8 * n * n) * (0.20 + darkLanes * 1.25) * heat * taper;
	vec3 velocity = normalize(vec3(-p.z, 0, p.x));
	float beta = 0.57 * sqrt(3.1 / radius);
	float boost = pow(sqrt(1.0 - beta * beta) / (1.0 - beta * dot(velocity, -rd)), 2.3);
	vec3 color = mix(vec3(0.9, 0.22, 0.075), vec3(1.2, 0.94, 0.73), smoothstep(0.18, 0.95, heat));
	return color * radiation * clamp(boost, 0.40, 2.1) * 1.38;
}
void main() {
	vec3 ro = camera(22.0);
	vec3 rd = ray(ro);
	vec3 position = ro;
	vec3 velocity = rd;
	vec3 col = vec3(0.0);
	float transmission = 1.0;
	float opaque = 0.0;
	float angularMomentum = length(cross(ro, rd));
	float h2 = angularMomentum * angularMomentum;
	// Velocity-Verlet integration; the thin disc's crossings are found exactly between steps.
	for (int i = 0; i < 280; i++) {
		float radius = length(position);
		if (radius < 1.015) { opaque = 1.0; break; }
		float stepSize = clamp((radius - 1.0) * 0.12, 0.024, 0.75);
		vec3 acceleration = -1.5 * h2 * position / pow(radius, 5.0);
		vec3 next = position + velocity * stepSize + 0.5 * acceleration * stepSize * stepSize;
		float nr = length(next);
		vec3 nextAcceleration = -1.5 * h2 * next / pow(max(nr, 1.0), 5.0);
		velocity += (acceleration + nextAcceleration) * (0.5 * stepSize);
		if ((position.y - 0.12) * (next.y - 0.12) < 0.0) {
			vec3 crossing = mix(position, next, (position.y - 0.12) / (position.y - next.y));
			col += transmission * disk(crossing, normalize(velocity));
			float r = length(crossing.xz);
			transmission *= 1.0 - smoothstep(3.02, 3.25, r) * smoothstep(9.6, 8.3, r) * 0.80;
		}
		if ((position.y + 0.12) * (next.y + 0.12) < 0.0) {
			vec3 crossing = mix(position, next, (position.y + 0.12) / (position.y - next.y));
			col += transmission * disk(crossing, normalize(velocity)) * 0.23;
			float r = length(crossing.xz);
			transmission *= 1.0 - smoothstep(3.02, 3.25, r) * smoothstep(9.6, 8.3, r) * 0.55;
		}
		position = next;
		if (nr > 34.0) break;
	}
	if (length(position) < 4.0) opaque = 1.0;
	vec2 uv = screen();
	float ring = 2.60 / 22.0 * magnification / 1.6;
	// The same bent ray reads the starfield, stretched into arcs near the ring of light; it is
	// shown only close round the hole, where the voyage's own stars cannot show the bending.
	vec3 escaped = normalize(velocity);
	vec2 skyUV = vec2(atan(escaped.z, escaped.x) / (2.0 * PI) + 0.5,
		asin(clamp(escaped.y, -1.0, 1.0)) / PI + 0.5);
	float bent = 1.0 - smoothstep(ring * 1.4, ring * 2.8, length(uv));
	if (opaque < 0.5) col += texture2D(sky, skyUV).rgb * transmission * 0.78 * bent;
	// A soft scattering halo follows the ring of light.
	float distanceFromRing = abs(length(uv) - ring);
	float scatter = exp(-distanceFromRing * distanceFromRing / (ring * ring * 0.035));
	col += vec3(0.24, 0.14, 0.08) * scatter * 0.24;
	if (opaque > 0.5 && length(col) < 0.07) col = vec3(0.0);
	gl_FragColor = outputLight(col, opaque);
}`;

/** A spiral galaxy: stars and absorbing dust through a thick disc, turning slowly. */
export const galaxyFragment = `${common}
vec3 galaxyFrame(vec3 p) {
	float c = cos(0.35);
	float s = sin(0.35);
	return vec3(p.x, p.y * c + p.z * s, -p.y * s + p.z * c);
}
vec3 rotateGalaxy(vec3 p) {
	float a = -time * 0.025;
	float c = cos(a);
	float s = sin(a);
	return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
}
void main() {
	vec3 ro = galaxyFrame(camera(26.0));
	vec3 rd = galaxyFrame(ray(camera(26.0)));
	float b = dot(ro, rd);
	float h = b * b - dot(ro, ro) + 169.0;
	if (h < 0.0) { gl_FragColor = vec4(0.0); return; }
	float near = max(0.0, -b - sqrt(h));
	float far = -b + sqrt(h);
	if (abs(rd.y) > 0.0001) {
		float a = (-1.45 - ro.y) / rd.y;
		float z = (1.45 - ro.y) / rd.y;
		near = max(near, min(a, z));
		far = min(far, max(a, z));
	}
	if (far <= near) { gl_FragColor = vec4(0.0); return; }
	vec3 col = vec3(0.0);
	vec3 transmission = vec3(1.0);
	float stepSize = (far - near) / 40.0;
	for (int i = 0; i < 40; i++) {
		vec3 p = rotateGalaxy(ro + rd * (near + (float(i) + 0.5) * stepSize));
		float r = length(p.xz);
		float phi = atan(p.z, p.x);
		float radial = exp(-r * 0.19) * smoothstep(12.5, 9.3, r);
		vec3 cloudCoord = vec3(p.x * 7.2, p.z * 7.2, p.y * 0.50);
		float cloud = fbm(cloudCoord);
		float small = noise(vec3(p.x * 19.0, p.z * 19.0, p.y * 3.0));
		float warp = (fbm(vec3(p.x * 0.37, p.z * 0.37, 6.0)) - 0.5) * 0.85;
		float spiral = phi - 4.3 * log(max(r, 1.6) / 1.6) + warp;
		float arms = exp(-pow(sin(spiral), 2.0) * 2.4) + 0.25 * exp(-pow(sin(spiral + 1.35), 2.0) * 10.0);
		arms *= smoothstep(1.3, 3.0, r);
		float height = exp(-p.y * p.y / (0.018 + 0.007 * r));
		float diffuse = radial * (0.56 + arms * 0.32) * height;
		float clusters = pow(smoothstep(0.37, 0.74, cloud), 2.0) * (0.55 + small * 0.90);
		float starLight = diffuse * (0.7 + clusters * 0.55);
		float bulge = exp(-(p.x * p.x + p.z * p.z) / 1.4 - p.y * p.y / 0.36);
		float bar = exp(-p.x * p.x / 12.0 - p.z * p.z / 0.95 - p.y * p.y / 0.085);
		float lane = exp(-pow(sin(spiral + 0.23 + (cloud - 0.5) * 0.48), 2.0) * 40.0);
		float branching = pow(1.0 - abs(fbm(vec3(p.x * 5.5, p.z * 5.5, 3.0)) - 0.5) * 2.0, 9.0);
		float fineDust = pow(1.0 - abs(small - 0.52) * 2.0, 6.0);
		float dust = radial * (lane * 0.55 + branching * 0.45 + fineDust * 0.22) * (0.25 + cloud * 0.95)
			* exp(-p.y * p.y / 0.018) * smoothstep(0.9, 2.8, r);
		vec3 absorption = vec3(1.7, 2.4, 3.2) * dust * stepSize * 1.7;
		vec3 warm = vec3(1.15, 1.04, 0.84);
		vec3 cool = vec3(0.69, 0.78, 0.89);
		vec3 stellarColor = mix(warm, cool, smoothstep(2.0, 10.0, r) * 0.73);
		vec3 emission = stellarColor * starLight * 2.8 + vec3(1.35, 1.10, 0.70) * (bulge * 0.85 + bar * 0.14);
		// Small pale star-forming knots interrupt the diffuse light of the arms.
		float knots = pow(smoothstep(0.59, 0.76, cloud), 3.0) * arms * radial * height;
		emission += vec3(0.88, 1.0, 1.18) * knots * 1.4;
		col += transmission * emission * stepSize;
		transmission *= exp(-absorption);
	}
	float plane = -ro.y / rd.y;
	vec3 surface = rotateGalaxy(ro + rd * plane);
	float grain = noise(vec3(surface.x * 90.0, surface.z * 90.0, 31.0));
	float detail = fbm(vec3(surface.x * 11.0, surface.z * 11.0, 2.0));
	col *= 0.56 + grain * 0.58 + detail * 0.60;
	float r = length(surface.xz);
	float a = atan(surface.z, surface.x) - 4.3 * log(max(r, 1.6) / 1.6);
	float tangled = fbm(vec3(surface.x * 3.5, surface.z * 3.5, 11.0)) + fbm(vec3(surface.x * 8.0, surface.z * 8.0, 3.0)) * 0.40;
	float veins = pow(clamp(1.0 - abs(tangled - 0.72) * 3.0, 0.0, 1.0), 11.0);
	float dustLane = exp(-pow(sin(a + 0.30 + (detail - 0.5) * 0.9), 2.0) * 20.0);
	float dustMask = (veins * 0.75 + dustLane * 0.48) * smoothstep(0.8, 2.8, r) * smoothstep(12.0, 8.0, r);
	col *= exp(-vec3(0.85, 1.25, 1.70) * dustMask * 1.15);
	gl_FragColor = outputLight(col, 0.0);
}`;

/** The galaxy's own stars, as points turning with it and dimmed where its dust lanes run. */
export const galaxyStarVertex = `precision highp float;
attribute vec3 stellarPosition;
attribute vec3 stellarColor;
attribute float stellarSize;
uniform vec2 resolution;
uniform float time;
uniform float inclination;
uniform float azimuth;
uniform float magnification;
uniform float roll;
varying vec3 color;
void main() {
	vec3 p = stellarPosition;
	float r = length(p.xz);
	float a = time * 0.025;
	float spiral = atan(p.z, p.x) - 4.3 * log(max(r, 1.6) / 1.6);
	float dust = exp(-pow(sin(spiral + 0.16), 2.0) * 35.0)
		* clamp(0.5 + 0.25 * sin(p.x * 1.5) * sin(p.z * 1.3), 0.1, 0.8) * smoothstep(2.0, 4.0, r);
	mat2 spin = mat2(cos(a), sin(a), -sin(a), cos(a));
	p.xz = spin * p.xz;
	float c = cos(0.35);
	float s = sin(0.35);
	p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
	vec3 ro = vec3(sin(azimuth) * cos(inclination), sin(inclination), cos(azimuth) * cos(inclination)) * 26.0;
	vec3 forward = normalize(-ro);
	vec3 right = normalize(cross(forward, vec3(0, 1, 0)));
	vec3 up = cross(right, forward);
	vec3 d = p - ro;
	float depth = dot(d, forward);
	vec2 projected = vec2(dot(d, right), dot(d, up)) * magnification / (1.6 * depth);
	projected = mat2(cos(-roll), sin(-roll), -sin(-roll), cos(-roll)) * projected;
	vec2 ndc = projected * vec2(2.0 * resolution.y / resolution.x, 2.0);
	gl_Position = vec4(ndc, clamp(depth / 50.0, 0.0, 1.0), 1.0);
	gl_PointSize = clamp(stellarSize * resolution.y * magnification / (depth * 26.0), 0.75, 7.0);
	color = stellarColor * (1.0 - dust * 0.75);
}`;

export const galaxyStarFragment = `precision mediump float;
varying vec3 color;
void main() {
	vec2 p = gl_PointCoord * 2.0 - 1.0;
	float r = dot(p, p);
	if (r > 1.0) discard;
	float light = exp(-r * 5.5) * 0.075;
	gl_FragColor = vec4(color * light, light);
}`;

/**
 * The Butterfly: two lobes of gas thrown off either way from a small bright star, blue near it
 * and warm at the ends, rippling slowly, with a dark torus of dust across the waist.
 */
export const nebulaFragment = `${common}
vec2 sphereBounds(vec3 ro, vec3 rd, float radius) {
	float b = dot(ro, rd);
	float h = b * b - dot(ro, ro) + radius * radius;
	if (h < 0.0) return vec2(-1.0);
	return vec2(max(0.0, -b - sqrt(h)), -b + sqrt(h));
}
vec3 nebulaNoise(vec3 p) {
	float n = fbm(p * 3.2);
	float fine = noise(p * 19.0);
	return vec3(n, fine, pow(clamp(1.0 - abs(n - 0.51) * 5.0, 0.0, 1.0), 4.0));
}
vec3 nebulaFrame(vec3 p) {
	float a = 0.48;
	float c = cos(a);
	float s = sin(a);
	return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}
void main() {
	vec3 ro = nebulaFrame(camera(22.0));
	vec3 rd = nebulaFrame(ray(camera(22.0)));
	vec3 col = vec3(0.0);
	vec2 bounds = sphereBounds(ro, rd, 8.0);
	if (bounds.x < 0.0) { gl_FragColor = vec4(0.0); return; }
	float stepSize = (bounds.y - bounds.x) / 72.0;
	vec3 transmission = vec3(1.0);
	for (int i = 0; i < 72; i++) {
		vec3 p = ro + rd * (bounds.x + (float(i) + 0.5) * stepSize);
		float h = abs(p.y);
		float r = length(p.xz);
		float opening = 0.20 + pow(h, 0.88) * 0.64;
		float envelope = smoothstep(6.7, 5.2, h) * smoothstep(0.15, 0.7, h);
		float ripple = 0.13 * sin(h * 6.5 - time * 0.22) + 0.18 * (fbm(p * 1.1) - 0.5);
		float wall = exp(-pow((r - opening - ripple) / (0.19 + h * 0.035), 2.0));
		float interior = exp(-r * r / (opening * opening)) * 0.12;
		vec3 n = nebulaNoise(vec3(p.x, p.y * 0.7, p.z));
		float ribbons = 0.12 + n.z * 0.85;
		float lobes = (wall + interior) * envelope * ribbons;
		vec3 color = mix(vec3(0.16, 0.60, 0.83), vec3(1.55, 0.44, 0.13), smoothstep(1.2, 5.4, h));
		col += transmission * color * lobes * stepSize * 1.8;
		float torus = exp(-p.y * p.y / 0.06) * exp(-pow((r - 1.0) / 0.65, 2.0)) * (0.4 + n.x);
		transmission *= exp(-vec3(1.6, 2.2, 2.9) * torus * stepSize * 2.4);
	}
	float impact = length(cross(ro, rd));
	col += vec3(0.73, 0.94, 1.25) * exp(-impact * impact / 0.035) * 1.65;
	col += vec3(0.12, 0.36, 0.46) * exp(-impact * impact / 0.6);
	gl_FragColor = outputLight(col, 0.0);
}`;

/**
 * The picture laid on the sky where the showpiece stands, with VOID's bloom: the bright parts
 * spill a little light round them. Premultiplied, faded in with the system, and softened at
 * the square's edges so that it never shows as a square.
 */
export const layVertex = `
attribute vec2 corner;
uniform vec4 spot;
varying vec2 vUV;
void main() {
	vUV = corner * 0.5 + 0.5;
	gl_Position = vec4((spot.x + corner.x * spot.z) / spot.w, spot.y + corner.y * spot.z, 0.0, 1.0);
}`;

export const layFragment = `precision highp float;
varying vec2 vUV;
uniform sampler2D source;
uniform vec2 resolution;
uniform float present;
vec3 highlight(vec4 s) {
	return s.rgb * s.a * smoothstep(0.38, 0.88, max(s.r, max(s.g, s.b)) * s.a);
}
void main() {
	vec4 base = texture2D(source, vUV);
	vec2 pixel = 1.0 / resolution;
	vec3 light = vec3(0.0);
	for (int i = 0; i < 8; i++) {
		float a = float(i) * 0.78539816;
		vec2 v = vec2(cos(a), sin(a)) * pixel;
		light += highlight(texture2D(source, vUV + v * 3.5)) * 0.040;
		light += highlight(texture2D(source, vUV + v * 8.0)) * 0.025;
		light += highlight(texture2D(source, vUV + v * 17.0)) * 0.014;
	}
	vec3 premult = base.rgb * base.a + light * 0.55;
	float alpha = max(base.a, clamp(max(light.r, max(light.g, light.b)) * 0.8, 0.0, 1.0));
	vec2 edge = min(vUV, 1.0 - vUV);
	float soft = smoothstep(0.0, 0.04, min(edge.x, edge.y)) * present;
	gl_FragColor = vec4(premult, alpha) * soft;
}`;
