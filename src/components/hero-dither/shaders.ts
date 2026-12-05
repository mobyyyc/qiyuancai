// The ink field and Bayer screen are adapted from React Bits Dither by David Haz.
// https://github.com/DavidHDev/react-bits/blob/c11eb578ae1c50f0cc04116554a4f23d58ccb24f/src/ts-default/Backgrounds/Dither/Dither.tsx
// See LICENSE.md in this directory.
export const vertexShader = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const protection = `
uniform vec4 uTitleClear;
uniform vec4 uCueClear;
uniform float uFeather;
uniform float uAspect;

float clearOfOval(vec2 uv, vec4 oval, float feather) {
  float radius = length((uv - oval.xy) / oval.zw);
  float distanceOutside = (radius - 1.0) * min(oval.z * uAspect, oval.w);
  float variation = 1.0 + 0.21 * sin(dot(uv, vec2(17.0, 11.0)))
    + 0.12 * sin(dot(uv, vec2(29.0, -13.0)));
  return smoothstep(0.0, feather * variation, distanceOutside);
}

float clearOfType(vec2 uv) {
  return clearOfOval(uv, uTitleClear, uFeather) * clearOfOval(uv, uCueClear, uFeather * 0.88);
}
`;

export const fieldShader = `#version 300 es
precision highp float;

uniform vec2 uFieldSize;
uniform float uTime;
uniform float uWaveSpeed;
uniform float uWaveFrequency;
uniform float uWaveAmplitude;
uniform float uContrast;
uniform vec4 uUpper;
uniform vec4 uLower;
uniform vec2 uFalloff;
uniform vec2 uDensity;
uniform vec3 uPointer;
uniform vec2 uReveal;
uniform float uIntro;
out vec4 outColor;

${protection}

vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
vec2 fade(vec2 t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }

float cnoise(vec2 P) {
  vec4 Pi = floor(P.xyxy) + vec4(0.0, 0.0, 1.0, 1.0);
  vec4 Pf = fract(P.xyxy) - vec4(0.0, 0.0, 1.0, 1.0);
  Pi = mod289(Pi);
  vec4 ix = Pi.xzxz;
  vec4 iy = Pi.yyww;
  vec4 fx = Pf.xzxz;
  vec4 fy = Pf.yyww;
  vec4 i = permute(permute(ix) + iy);
  vec4 gx = fract(i * (1.0 / 41.0)) * 2.0 - 1.0;
  vec4 gy = abs(gx) - 0.5;
  vec4 tx = floor(gx + 0.5);
  gx = gx - tx;
  vec2 g00 = vec2(gx.x, gy.x);
  vec2 g10 = vec2(gx.y, gy.y);
  vec2 g01 = vec2(gx.z, gy.z);
  vec2 g11 = vec2(gx.w, gy.w);
  vec4 norm = taylorInvSqrt(vec4(dot(g00, g00), dot(g01, g01), dot(g10, g10), dot(g11, g11)));
  g00 *= norm.x;
  g01 *= norm.y;
  g10 *= norm.z;
  g11 *= norm.w;
  float n00 = dot(g00, vec2(fx.x, fy.x));
  float n10 = dot(g10, vec2(fx.y, fy.y));
  float n01 = dot(g01, vec2(fx.z, fy.z));
  float n11 = dot(g11, vec2(fx.w, fy.w));
  vec2 fadeXY = fade(Pf.xy);
  vec2 nx = mix(vec2(n00, n01), vec2(n10, n11), fadeXY.x);
  return 2.3 * mix(nx.x, nx.y, fadeXY.y);
}

float deposit(vec2 point, vec2 center, vec2 direction, vec2 radius) {
  vec2 axis = normalize(direction);
  vec2 delta = point - center;
  vec2 arc = vec2(dot(delta, axis), dot(delta, vec2(-axis.y, axis.x))) / radius;
  return 1.0 - smoothstep(0.15, 1.2, length(arc));
}

// Broad, overlapping ink washes share a slow deformation. Open pockets in the
// washes give each corner its own silhouette without repeated bands.
float flow(vec2 uv) {
  float phase = uTime * uWaveSpeed;
  vec2 bend = vec2(
    sin(uv.y * uWaveFrequency * 2.0 + phase * 0.8),
    cos(uv.x * uWaveFrequency * 2.6 - phase * 0.59)
  );
  vec2 p = uv + bend * uWaveAmplitude * 0.16;
  float upper = deposit(p, vec2(0.105, 0.205), vec2(0.29, 0.96), vec2(0.32, 0.112));
  float shoulder = deposit(p, vec2(0.235, 0.107), vec2(0.96, 0.29), vec2(0.25, 0.100));
  float upperPocket = deposit(p, vec2(0.205, 0.218), vec2(0.83, -0.55), vec2(0.163, 0.115));

  float lower = deposit(p, vec2(0.830, 0.840), vec2(0.92, 0.39), vec2(0.34, 0.135));
  float tail = deposit(p, vec2(0.927, 0.707), vec2(0.57, 0.82), vec2(0.235, 0.108));
  float lowerPocket = deposit(p, vec2(0.898, 0.774), vec2(0.46, 0.88), vec2(0.143, 0.099));

  float sage = (upper + shoulder * (1.0 - upper) * 0.82) * (1.0 - 0.68 * upperPocket);
  float stone = (lower + tail * (1.0 - lower) * 0.73) * (1.0 - 0.78 * lowerPocket);
  return 0.19 + 0.66 * max(sage, stone);
}

float imprint(vec2 uv, vec4 region, float direction, float seed) {
  vec2 offset = max(vec2(0.0), (uv - region.xy) * direction / region.zw);
  float diagonal = offset.x + offset.y + 0.32 * offset.x * offset.y;
  if (diagonal > uFalloff.y + 0.12) return 0.0;
  float erosion = 0.06 * cnoise(uv * vec2(3.4, 3.1) + seed);
  return 1.0 - smoothstep(uFalloff.x, uFalloff.y, diagonal + erosion);
}

float screenFeather(vec2 uv) {
  vec2 edge = min(uv, 1.0 - uv) * vec2(uAspect, 1.0);
  vec2 depth = vec2(0.052, 0.057) + 0.018 * sin(uv.yx * vec2(21.0, 19.0) + vec2(1.3, 3.8));
  depth.x *= mix(0.58, 1.0, smoothstep(0.42, 1.1, uAspect));
  return smoothstep(0.0, depth.x, edge.x) * smoothstep(0.0, depth.y, edge.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uFieldSize;
  uv.y = 1.0 - uv.y;
  float clearance = clearOfType(uv);
  if (clearance == 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float upper = imprint(uv, uUpper, 1.0, 9.2) * uDensity.x;
  upper *= 1.0 - smoothstep(0.51, 0.69, uv.y);
  float lower = imprint(uv, uLower, -1.0, 3.7) * uDensity.y;
  // Sweep the lower field away from the cue before it reaches the bottom edge.
  float sweep = uv.x + (0.94 - uv.y) * 0.30 + 0.045 * sin(uv.y * 9.0);
  lower *= mix(1.0, smoothstep(0.45, 0.83, sweep), smoothstep(0.64, 0.99, uv.y));
  float envelope = max(upper, lower) * clearance * screenFeather(uv) * uIntro;
  if (envelope <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  float tone = (flow(uv) - 0.5) * uContrast + 0.5;

  vec2 pointerDelta = (uv - uPointer.xy) * vec2(uAspect, 1.0);
  float reveal = (1.0 - smoothstep(0.015, uReveal.x, length(pointerDelta)))
    * uPointer.z * clearOfType(uPointer.xy);
  float coverage = envelope * (0.075 + 0.57 * smoothstep(0.10, 0.90, tone + reveal * uReveal.y));
  outColor = vec4(coverage, lower / max(upper + lower, 0.001), 0.0, 1.0);
}
`;

export const inkShader = `#version 300 es
precision highp float;

uniform sampler2D uField;
uniform vec2 uResolution;
uniform float uCell;
uniform vec3 uSageInk;
uniform vec3 uWarmInk;
uniform float uInkOpacity;
out vec4 outColor;

${protection}

const float bayer8[64] = float[64](
   0.0, 48.0, 12.0, 60.0,  3.0, 51.0, 15.0, 63.0,
  32.0, 16.0, 44.0, 28.0, 35.0, 19.0, 47.0, 31.0,
   8.0, 56.0,  4.0, 52.0, 11.0, 59.0,  7.0, 55.0,
  40.0, 24.0, 36.0, 20.0, 43.0, 27.0, 39.0, 23.0,
   2.0, 50.0, 14.0, 62.0,  1.0, 49.0, 13.0, 61.0,
  34.0, 18.0, 46.0, 30.0, 33.0, 17.0, 45.0, 29.0,
  10.0, 58.0,  6.0, 54.0,  9.0, 57.0,  5.0, 53.0,
  42.0, 26.0, 38.0, 22.0, 41.0, 25.0, 37.0, 21.0
);

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 field = texture(uField, (cell + 0.5) * uCell / uResolution).rg;
  float titleClearance = clearOfType(vec2(uv.x, 1.0 - uv.y));
  if (field.r <= 0.002 || titleClearance == 0.0) {
    outColor = vec4(0.0);
    return;
  }

  ivec2 address = ivec2(mod(cell, 8.0));
  float threshold = (bayer8[address.y * 8 + address.x] + 0.5) / 64.0;
  // Ease each cell through its threshold as the ink density changes.
  float pixel = smoothstep(threshold - 0.02, threshold + 0.02, field.r);
  float alpha = pixel * smoothstep(0.005, 0.047, field.r) * titleClearance * uInkOpacity;
  vec3 ink = mix(uSageInk, uWarmInk, field.g);
  outColor = vec4(ink * alpha, alpha);
}
`;
