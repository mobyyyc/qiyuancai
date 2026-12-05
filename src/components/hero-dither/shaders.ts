// The wave field and rotated halftone screen are adapted from React Bits Dither by David Haz.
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
uniform vec4 uPull;
uniform float uTension;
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

float deformation(vec2 uv, vec4 region, float direction, float tension) {
  if (abs(tension) < 0.001 || uPull.w != direction) return 0.0;

  vec2 normal = normalize(1.0 / (region.zw * vec2(uAspect, 1.0))) * direction;
  vec2 tangent = vec2(-normal.y, normal.x);
  vec2 offset = (uv - uPull.xy) * vec2(uAspect, 1.0);
  float across = dot(offset, tangent);
  float along = dot(offset, normal);
  // A narrow stretch joins the rounded lobe to the original ink field.
  vec2 neck = vec2(across / 0.050, (along + 0.045) / 0.096);
  vec2 drop = vec2(across / 0.048, (along - 0.028) / 0.058);
  return tension * max(0.65 * exp(-dot(neck, neck)), exp(-dot(drop, drop)));
}

float imprint(vec2 uv, vec4 region, float direction, float seed, float tension) {
  vec2 offset = max(vec2(0.0), (uv - region.xy) * direction / region.zw);
  float diagonal = offset.x + offset.y + 0.32 * offset.x * offset.y;
  float pull = deformation(uv, region, direction, tension);
  if (diagonal - pull > uFalloff.y + 0.28) return 0.0;

  vec2 landscape = uv * vec2(7.0, 6.0) + seed;
  float erosion = 0.18 * cnoise(landscape) + 0.077 * cnoise(landscape * 2.25);
  return 1.0 - smoothstep(uFalloff.x, uFalloff.y, diagonal + erosion - pull);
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
  float tension = uPull.z * uTension * clearOfType(uPull.xy);
  float upper = imprint(uv, uUpper, 1.0, 9.2, tension) * uDensity.x;
  float lower = imprint(uv, uLower, -1.0, 3.7, tension) * uDensity.y;
  // Sweep the lower field away from the cue before it reaches the bottom edge.
  float sweep = uv.x + (0.94 - uv.y) * 0.30 + 0.045 * sin(uv.y * 9.0);
  lower *= mix(1.0, smoothstep(0.45, 0.83, sweep), smoothstep(0.64, 0.99, uv.y));
  float envelope = max(upper, lower) * clearance * screenFeather(uv) * uIntro;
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

vec2 halftoneScreen(vec2 cell) {
  return vec2(cell.x + cell.y, cell.x - cell.y) * 0.70710678 / 4.0;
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
  vec2 screen = halftoneScreen(printed);
  float grain = fract(sin(dot(floor(screen), vec2(127.1, 311.7))) * 43758.5453);
  float scatter = 1.0 - smoothstep(0.09, 0.38, field.r);
  float coverage = field.r * mix(1.0, mix(0.38, 1.65, grain), scatter);
  float radius = sqrt(coverage) * 0.74;
  float antialias = 0.06;
  float distanceToDot = length(fract(screen) - 0.5) * 1.41421356;
  float dotShape = 1.0 - smoothstep(radius - antialias, radius + antialias, distanceToDot);
  float alpha = dotShape * smoothstep(0.008, 0.18, coverage) * titleClearance * uInkOpacity;
  vec3 ink = mix(uSageInk, uWarmInk, field.g);
  outColor = vec4(ink * alpha, alpha);
}
`;
