// The wave field and rotated halftone screen are adapted from React Bits Dither by David Haz.
// https://github.com/DavidHDev/react-bits/blob/c11eb578ae1c50f0cc04116554a4f23d58ccb24f/src/ts-default/Backgrounds/Dither/Dither.tsx
// See LICENSE.md in this directory.
export const vertexShader = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const protection = `
uniform vec4 uTitleBox;
uniform vec4 uCueBox;
uniform float uFeather;
uniform float uAspect;

float clearOfBox(vec2 uv, vec4 box) {
  vec2 outside = max(max(box.xy - uv, uv - box.zw), vec2(0.0));
  outside.x *= uAspect;
  return smoothstep(0.0, uFeather, length(outside));
}

float clearOfType(vec2 uv) {
  return clearOfBox(uv, uTitleBox) * clearOfBox(uv, uCueBox);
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

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 1.0;
  for (int i = 0; i < 4; i++) {
    value += amp * abs(cnoise(p));
    p *= uWaveFrequency;
    amp *= uWaveAmplitude;
  }
  return value;
}

float pattern(vec2 p) {
  vec2 p2 = p - uTime * uWaveSpeed;
  return fbm(p + fbm(p2));
}

float imprint(vec2 uv, vec4 region, float slant, float seed) {
  vec2 offset = (uv - region.xy) / region.zw;
  offset.x += slant * offset.y;
  float distanceToRegion = length(offset);
  if (distanceToRegion > uFalloff.y + 0.2) return 0.0;
  vec2 landscape = uv * vec2(7.0, 5.0) + seed;
  float irregularity = 0.16 * cnoise(landscape) + 0.05 * cnoise(landscape * 2.35);
  return 1.0 - smoothstep(uFalloff.x, uFalloff.y, distanceToRegion + irregularity);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uFieldSize;
  uv.y = 1.0 - uv.y;
  float clearance = clearOfType(uv);
  if (clearance == 0.0) {
    outColor = vec4(0.0);
    return;
  }
  float upper = imprint(uv, uUpper, -0.38, 9.2) * uDensity.x;
  float lower = imprint(uv, uLower, -0.65, 3.7) * uDensity.y;
  // Keep the lower field to the right of the centered scroll cue as it meets the bottom edge.
  lower *= mix(1.0, smoothstep(0.47, 0.75, uv.x), smoothstep(0.73, 0.96, uv.y));
  float envelope = max(upper, lower) * clearance * uIntro;
  if (envelope <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0);
  float terrain = pattern(p * vec2(1.65, 1.85) + vec2(1.37, 2.24));
  float strata = 0.5 + 0.5 * cos(6.2831853 * (terrain * 1.65 + p.y * 1.12 - p.x * 0.24));
  float tone = (mix(terrain, strata, 0.29) - 0.5) * uContrast + 0.5;

  vec2 pointerDelta = (uv - uPointer.xy) * vec2(uAspect, 1.0);
  float reveal = (1.0 - smoothstep(0.015, uReveal.x, length(pointerDelta)))
    * uPointer.z * clearOfType(uPointer.xy);
  float coverage = envelope * (0.09 + 0.77 * smoothstep(0.12, 0.88, tone + reveal * uReveal.y));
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

float halftoneDistance(vec2 cell) {
  vec2 screen = vec2(cell.x + cell.y, cell.x - cell.y) * 0.70710678 / 4.0;
  return length(fract(screen) - 0.5) * 1.41421356;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  vec2 field = texture(uField, uv).rg;
  float titleClearance = clearOfType(vec2(uv.x, 1.0 - uv.y));
  if (field.r <= 0.002 || titleClearance == 0.0) {
    outColor = vec4(0.0);
    return;
  }

  vec2 grid = gl_FragCoord.xy / uCell;
  vec2 printed = mix(grid, floor(grid) + 0.5, 0.23);
  float radius = sqrt(field.r) * 0.74;
  float antialias = 0.06;
  float dotShape = 1.0 - smoothstep(radius - antialias, radius + antialias, halftoneDistance(printed));
  float alpha = dotShape * smoothstep(0.008, 0.18, field.r) * titleClearance * uInkOpacity;
  vec3 ink = mix(uSageInk, uWarmInk, field.g);
  outColor = vec4(ink * alpha, alpha);
}
`;
