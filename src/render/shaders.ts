// Surfaces are drawn once into three textures (colour and light, normal and depth, details).
// Every art style is then one pass over those textures, so a new style is only new numbers.

const NOISE = /* glsl */ `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.1 + 7.) * .3 + noise(p * 4.3 + 3.) * .2; }
`

export const surfaceVertex = /* glsl */ `
in vec4 info;
uniform float uGhost[12];
uniform bool uCull;
out vec3 vWorld, vNormal, vInfo;
out vec2 vUv2;
out float vDepth, vGhost;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vec4 view = viewMatrix * world;
  vWorld = world.xyz; vNormal = mat3(modelMatrix) * normal; vInfo = info.xyz; vUv2 = uv; vDepth = -view.z; vGhost = uGhost[int(info.w + .5)];
  gl_Position = uCull && vGhost > 0. ? vec4(2., 2., 2., 1.) : projectionMatrix * view;
}`

export const surfaceFragment = /* glsl */ `
layout(location = 0) out vec4 oColour;
layout(location = 1) out vec4 oNormal;
layout(location = 2) out vec4 oInfo;
in vec3 vWorld, vNormal, vInfo;
in vec2 vUv2;
in float vDepth, vGhost;
uniform vec3 uColour, uSecond;
uniform float uGloss, uGlow, uSea, uLeaf, uId, uTime, uSoft;
uniform sampler2D uMap, tNear, tFar;
uniform bool uUseMap;
uniform mat4 uNear, uFar;
${NOISE}
float lit(sampler2D map, vec3 c, float radius) {
  float sum = 0.;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) sum += step(c.z, texture(map, c.xy + vec2(x, y) * radius).r);
  return sum / 25.;
}
void main() {
  vec3 n = normalize(gl_FrontFacing || uLeaf > 0. ? vNormal : -vNormal);
  vec3 a = (uNear * vec4(vWorld + n * (.016 + uLeaf * .5), 1.)).xyz * .5 + .5, b = (uFar * vec4(vWorld + n * (.09 + uLeaf * .6), 1.)).xyz * .5 + .5;
  vec2 ia = abs(a.xy - .5), ib = abs(b.xy - .5);
  float shadow = max(ia.x, ia.y) < .49 ? lit(tNear, a, uSoft * .0011) : max(ib.x, ib.y) < .49 ? lit(tFar, b, .0005) : 1.;
  vec3 colour = mix(uColour, uSecond, vInfo.y) * vInfo.x;
  if (uUseMap) colour = texture(uMap, vUv2).rgb;
  if (uSea > 0.) {
    // Short horizontal glints that stretch with distance.
    float far = length(vWorld.xz), g = noise(vec2(vWorld.x * .16, vWorld.z * .8 + uTime * .25)) * noise(vec2(vWorld.x * .05 - uTime * .1, vWorld.z * .3));
    colour = mix(colour, uSecond, smoothstep(.42, .46, g) * .6 * (1. - smoothstep(60., 260., far)));
  }
  oColour = vec4(colour, shadow);
  oNormal = vec4(n, vDepth);
  oInfo = vec4(fract(vInfo.z + uId), uGloss, uGlow - vGhost, uLeaf); // glow below zero marks a see-through tree
}`

export const shadowVertex = /* glsl */ `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
export const shadowFragment = /* glsl */ `out vec4 o; void main() { o = vec4(1.); }`

export const screenVertex = /* glsl */ `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`

const CAMERA = /* glsl */ `
uniform sampler2D tNormal;
uniform mat4 uUnproject, uCamera;
uniform vec3 uEye;
vec3 rayAt(vec2 uv) { vec4 p = uUnproject * vec4(uv * 2. - 1., 1., 1.); p.xyz /= p.w; return mat3(uCamera) * (p.xyz / -p.z); }
`

export const aoFragment = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform mat4 uViewProjection;
${CAMERA}${NOISE}
void main() {
  vec4 nd = texture(tNormal, vUv);
  if (nd.w == 0.) { o = vec4(1.); return; }
  vec3 p = uEye + rayAt(vUv) * nd.w;
  float close = 1. - smoothstep(1.4, 2.4, length(p.xz)), radius = mix(.75, .16, close), hidden = 0.;
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.);
  float turn = (cell.x * 4. + cell.y) / 16.;
  for (int i = 0; i < 16; i++) {
    float k = (float(i) + .5) / 16., phi = 2.39996 * float(i) + turn * 6.2832, z = 1. - 2. * k;
    vec3 d = vec3(sqrt(1. - z * z) * vec2(cos(phi), sin(phi)), z);
    d = normalize(d + nd.xyz * 1.02) * radius * mix(.15, 1., fract(k * 7. + turn));
    vec4 c = uViewProjection * vec4(p + d, 1.);
    float there = texture(tNormal, c.xy / c.w * .5 + .5).w, gap = c.w - there;
    if (there > 0. && gap > .003 + c.w * .0006) hidden += smoothstep(1., .3, gap / (radius * 1.6));
  }
  o = vec4(1. - hidden / 16.);
}`

export const styleFragment = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tColour, tInfo, tAo;
uniform vec2 uSize;
uniform float uPx;
uniform vec3 uSunDir, uDiscDir;
uniform vec3 cTop, cLow, cSun, cShade, cInk, cLight;
uniform float flat_, steps, shade, ao, skyBands, line, lineTint, grain, gradient, disc, cloud, gloss;
${CAMERA}${NOISE}

float band(float x, float n, float soft) { x *= n; return (floor(x) + smoothstep(.5 - soft, .5 + soft, fract(x))) / n; }

vec3 sky(vec3 ray) {
  vec3 d = normalize(ray);
  float t = pow(smoothstep(-.02, .62, d.y), .75);
  if (skyBands > 0.) t = mix(t, band(t, skyBands + 2., .04), .65);
  vec3 c = mix(cLow, cTop, t);
  float away = acos(clamp(dot(d, normalize(uDiscDir)), -1., 1.));
  if (disc > 0.) {
    c = mix(c, cLight, .5 * exp(-away * 3.2) * min(1., disc * 8.));
    c = mix(c, cLight, smoothstep(disc + .002, disc - .002, away));
  }
  if (cloud > 0.) {
    float th = atan(d.x, -d.z), e = d.y;
    float shape = noise(vec2(th * 5., e * 26.)) * .6 + noise(vec2(th * 13. + 4., e * 60.)) * .4;
    float puff = smoothstep(.6, skyBands > 0. ? .605 : .68, shape) * smoothstep(.03, .09, e) * smoothstep(.5, .2, e);
    c = mix(c, mix(cLight, cLow, .3), puff * cloud * .8);
  }
  return c;
}

/** Colour of the scene at a point before any marks are drawn. */
vec3 paint(vec2 uv) {
  vec4 nd = texture(tNormal, uv);
  vec3 ray = rayAt(uv);
  if (nd.w == 0.) return sky(ray);
  vec4 base = texture(tColour, uv), info = texture(tInfo, uv);
  vec3 p = uEye + ray * nd.w, n = nd.xyz, view = normalize(-ray);
  vec2 q = 2. / uSize;
  float open = (texture(tAo, uv + q * vec2(.5, .5)).r + texture(tAo, uv + q * vec2(-1.5, .5)).r + texture(tAo, uv + q * vec2(.5, -1.5)).r + texture(tAo, uv + q * vec2(-1.5, -1.5)).r) / 4.;
  open = mix(1., pow(open, 1.6), ao);
  float sun = max(dot(n, uSunDir), 0.) * base.a;
  float level = steps == 0. ? smoothstep(0., .75, sun) : steps == 1. ? smoothstep(.1, .13, max(dot(n, uSunDir), 0.)) * smoothstep(.3, .7, base.a) : band(smoothstep(0., .8, sun), steps, .04);
  vec3 real = base.rgb * (cSun * sun * mix(.6, .9, shade) + mix(vec3(1.), cShade * 1.5, .3) * mix(.85, .62, shade) * (.75 + .25 * n.y) * open);
  vec3 tint = mix(vec3(1.), cShade, shade);
  vec3 poster = base.rgb * mix(tint, mix(vec3(1.), cSun, .5), level) * mix(vec3(1.), tint, (1. - open) * .8);
  float shine = pow(max(dot(reflect(-uSunDir, n), view), 0.), mix(20., 260., info.g)) * base.a * info.g;
  float rim = pow(1. - max(dot(n, view), 0.), 4.) * info.g;
  vec3 c = mix(real, poster, flat_) + gloss * (shine * 1.3 * cSun + rim * .3 * cLow);
  float r = length(p.xz);
  c *= mix(vec3(1.), tint, gradient * .75 * smoothstep(2.4, 6., r) * (1. - smoothstep(-2., 7., p.y)));
  return mix(c, base.rgb, max(info.b, 0.));
}

/** How strongly an outline passes here. Inverse depth is linear on a flat surface, so only real edges count. */
float edge(vec2 uv, float w) {
  vec2 q = w / uSize;
  vec4 c = texture(tNormal, uv), l = texture(tNormal, uv - vec2(q.x, 0)), r = texture(tNormal, uv + vec2(q.x, 0)), d = texture(tNormal, uv - vec2(0, q.y)), u = texture(tNormal, uv + vec2(0, q.y));
  float ic = c.w > 0. ? 1. / c.w : 1e-4;
  vec4 i = vec4(l.w > 0. ? 1. / l.w : 1e-4, r.w > 0. ? 1. / r.w : 1e-4, d.w > 0. ? 1. / d.w : 1e-4, u.w > 0. ? 1. / u.w : 1e-4);
  float jump = (abs(i.x + i.y - 2. * ic) + abs(i.z + i.w - 2. * ic)) / max(ic, max(max(i.x, i.y), max(i.z, i.w)));
  float bend = max(max(1. - dot(c.xyz, l.xyz), 1. - dot(c.xyz, r.xyz)), max(1. - dot(c.xyz, d.xyz), 1. - dot(c.xyz, u.xyz)));
  vec4 info = texture(tInfo, uv);
  float id = info.r;
  float other = max(max(abs(id - texture(tInfo, uv - vec2(q.x, 0)).r), abs(id - texture(tInfo, uv + vec2(q.x, 0)).r)), max(abs(id - texture(tInfo, uv - vec2(0, q.y)).r), abs(id - texture(tInfo, uv + vec2(0, q.y)).r)));
  // The drawn shot is a mark already and gets no outline of its own.
  other *= 1. - max(info.b, max(max(texture(tInfo, uv - vec2(q.x, 0)).b, texture(tInfo, uv + vec2(q.x, 0)).b), max(texture(tInfo, uv - vec2(0, q.y)).b, texture(tInfo, uv + vec2(0, q.y)).b)));
  // Leaves are drawn as one clump, not one by one.
  if (info.a > 0.) jump *= step(.002, other);
  // Far away, lines crowd together: keep only silhouettes there.
  float near = c.w > 0. ? smoothstep(60., 12., c.w * (length(uEye) > 15. ? .4 : 1.)) : 0.;
  return max(smoothstep(.02, .06, jump), near * max(smoothstep(.12, .45, bend), .75 * smoothstep(.002, .006, other)));
}

void main() {
  vec2 p = vUv * uSize / uPx;
  vec3 c = paint(vUv);
  if (line > 0.) c = mix(c, mix(cInk, c * c * .45, lineTint), edge(vUv, line * uPx * .62));
  if (grain > 0.) c *= 1. + grain * (.16 * (noise(p * 1.3) - .5) + .12 * (hash(floor(p * uPx)) - .5) + .07 * (fbm(p * .05) - .5));
  if (flat_ < 1.) c = mix(c, mix(c, .75 + .25 * tanh((c - .75) / .25), step(.75, c)), 1. - flat_);
  // Outlines reach one line width past a see-through tree and fade with it.
  vec2 q = max(line, 1.) * uPx / uSize;
  float ghost = min(min(texture(tInfo, vUv).b, min(texture(tInfo, vUv + vec2(q.x, 0)).b, texture(tInfo, vUv - vec2(q.x, 0)).b)), min(texture(tInfo, vUv + vec2(0, q.y)).b, texture(tInfo, vUv - vec2(0, q.y)).b));
  o = vec4(max(c, 0.), 1. + min(ghost, 0.) * .85);
}`

export const finishFragment = /* glsl */ `
in vec2 vUv; out vec4 o;
uniform sampler2D tImage;
uniform vec2 uSize;
uniform sampler2D tNormal;
uniform float uPx, uFocus, blur;
/** Blur in pixels, for things behind the point the camera looks at. More blur also starts closer: past .7 it reaches the far end of the table. */
float softness(vec2 uv) {
  float depth = texture(tNormal, uv).w, start = mix(6., .2, blur);
  return blur * smoothstep(start, start + mix(35., 2., blur), (depth > 0. ? depth : 1e3) - uFocus) * 12. * uPx;
}
float luma(vec3 c) { return dot(sqrt(c), vec3(.3, .6, .1)); }
vec3 smoothEdges(vec2 uv) {
  vec2 q = 1. / uSize;
  vec3 m = textureLod(tImage, uv, 0.).rgb;
  float a = luma(textureLod(tImage, uv + q * vec2(-1, -1), 0.).rgb), b = luma(textureLod(tImage, uv + q * vec2(1, -1), 0.).rgb), c = luma(textureLod(tImage, uv + q * vec2(-1, 1), 0.).rgb), d = luma(textureLod(tImage, uv + q, 0.).rgb), e = luma(m);
  float lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d)));
  if (hi - lo < .06) return m;
  vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + c + d) * .03, .008)), -6., 6.) * q;
  vec3 near = .5 * (textureLod(tImage, uv - dir / 6., 0.).rgb + textureLod(tImage, uv + dir / 6., 0.).rgb);
  vec3 wide = near * .5 + .25 * (textureLod(tImage, uv - dir * .5, 0.).rgb + textureLod(tImage, uv + dir * .5, 0.).rgb);
  float l = luma(wide);
  return l < lo || l > hi ? near : wide;
}
void main() {
  vec3 c = smoothEdges(vUv);
  float amount = blur > 0. ? softness(vUv) : 0.;
  if (amount > .5) {
    vec3 sum = c; float n = 1.;
    for (int i = 1; i < 32; i++) {
      float r = sqrt(float(i) / 32.) * amount, a = float(i) * 2.39996;
      vec2 at = vUv + vec2(cos(a), sin(a)) * r / uSize;
      // Sharp things in front do not smear into the background.
      float w = smoothstep(r - 1., r, softness(at) + .5);
      sum += textureLod(tImage, at, 0.).rgb * w; n += w;
    }
    c = sum / n;
  }
  vec3 glow = (textureLod(tImage, vUv, 4.).rgb + textureLod(tImage, vUv, 5.).rgb + textureLod(tImage, vUv, 6.).rgb) / 3.;
  c += .3 * max(glow - .45, 0.);
  c = clamp(c, 0., 1.);
  o = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)), 1.);
}`
