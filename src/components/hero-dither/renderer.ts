import { fieldShader, inkShader, vertexShader } from "./shaders";

export type Point = readonly [number, number];
export type Triple = readonly [number, number, number];
export type Oval = readonly [centerX: number, centerY: number, radiusX: number, radiusY: number];
export type Pull = readonly [x: number, y: number, strength: number, corner: number];

type Layout = {
  // Corner origins and how far the ink reaches horizontally and vertically.
  upper: Oval;
  lower: Oval;
  density: Point;
  pixelSize: number;
  maxDpr: number;
};

export type DitherSettings = {
  wide: Layout;
  narrow: Layout;
  ink: { sage: Triple; warm: Triple; opacity: number };
  wave: { speed: number; frequency: number; amplitude: number; contrast: number };
  // Inner and outer distances along each corner's diagonal.
  falloff: Point;
  // Minimum clear width and height as fractions of the opening viewport.
  titleSafe: Point;
  typeFeather: number;
  // Radius in viewport heights and local increase in tone.
  reveal: Point;
  tension: number;
  introSeconds: number;
};

export const defaultSettings: DitherSettings = {
  wide: {
    upper: [0.015, 0.018, 0.73, 0.60],
    lower: [0.985, 0.983, 0.91, 0.77],
    density: [0.72, 1],
    pixelSize: 2.4,
    maxDpr: 1.4,
  },
  narrow: {
    upper: [0.015, 0.014, 0.84, 0.43],
    lower: [0.986, 0.986, 1.04, 0.57],
    density: [0.45, 0.82],
    pixelSize: 2.15,
    maxDpr: 1.2,
  },
  ink: { sage: [104 / 255, 108 / 255, 94 / 255], warm: [119 / 255, 111 / 255, 98 / 255], opacity: 0.51 },
  wave: { speed: 0.046, frequency: 2.7, amplitude: 0.32, contrast: 1.2 },
  falloff: [0.32, 1.12],
  titleSafe: [0.65, 0.35],
  typeFeather: 0.105,
  reveal: [0.216, 0.235],
  tension: 0.48,
  introSeconds: 1.5,
};

type Program = {
  handle: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
};

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  gl.deleteShader(shader);
  return null;
}

function link(gl: WebGL2RenderingContext, vertex: WebGLShader, source: string): Program | null {
  const fragment = compile(gl, gl.FRAGMENT_SHADER, source);
  if (!fragment) return null;
  const handle = gl.createProgram();
  if (handle) {
    gl.attachShader(handle, vertex);
    gl.attachShader(handle, fragment);
    gl.linkProgram(handle);
  }
  gl.deleteShader(fragment);
  if (!handle) return null;
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    gl.deleteProgram(handle);
    return null;
  }

  const uniforms: Program["uniforms"] = {};
  const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS);
  for (let index = 0; index < count; index++) {
    const name = gl.getActiveUniform(handle, index)!.name;
    uniforms[name] = gl.getUniformLocation(handle, name);
  }
  return { handle, uniforms };
}

type View = {
  width: number;
  height: number;
  layout: Layout;
  titleClear: Oval;
  cueClear: Oval;
};

export function createDitherRenderer(canvas: HTMLCanvasElement, settings: DitherSettings) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const context = gl;

  const vertex = compile(gl, gl.VERTEX_SHADER, vertexShader);
  if (!vertex) return null;
  const field = link(gl, vertex, fieldShader);
  const ink = link(gl, vertex, inkShader);
  gl.deleteShader(vertex);

  const texture = gl.createTexture();
  const buffer = gl.createFramebuffer();
  function dispose() {
    if (field) context.deleteProgram(field.handle);
    if (ink) context.deleteProgram(ink.handle);
    context.deleteTexture(texture);
    context.deleteFramebuffer(buffer);
  }
  if (!field || !ink || !texture || !buffer) {
    dispose();
    return null;
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  gl.useProgram(field.handle);
  const wave = settings.wave;
  gl.uniform1f(field.uniforms.uWaveSpeed, wave.speed);
  gl.uniform1f(field.uniforms.uWaveFrequency, wave.frequency);
  gl.uniform1f(field.uniforms.uWaveAmplitude, wave.amplitude);
  gl.uniform1f(field.uniforms.uContrast, wave.contrast);
  gl.uniform2f(field.uniforms.uFalloff, ...settings.falloff);
  gl.uniform2f(field.uniforms.uReveal, ...settings.reveal);
  gl.uniform1f(field.uniforms.uTension, settings.tension);

  gl.useProgram(ink.handle);
  gl.uniform3f(ink.uniforms.uSageInk, ...settings.ink.sage);
  gl.uniform3f(ink.uniforms.uWarmInk, ...settings.ink.warm);
  gl.uniform1f(ink.uniforms.uInkOpacity, settings.ink.opacity);
  gl.uniform1i(ink.uniforms.uField, 0);

  let fieldWidth = 0;
  let fieldHeight = 0;
  return {
    resize({ width, height, layout, titleClear, cueClear }: View) {
      const ratio = Math.min(devicePixelRatio || 1, layout.maxDpr, Math.sqrt(2_100_000 / (width * height)));
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      // Sample the continuous tone at a lower resolution than the printed dot screen.
      fieldWidth = Math.ceil(width / 4);
      fieldHeight = Math.ceil(height / 4);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fieldWidth, fieldHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!complete) return false;

      for (const program of [field, ink]) {
        gl.useProgram(program.handle);
        gl.uniform4f(program.uniforms.uTitleClear, ...titleClear);
        gl.uniform4f(program.uniforms.uCueClear, ...cueClear);
        gl.uniform1f(program.uniforms.uFeather, settings.typeFeather);
        gl.uniform1f(program.uniforms.uAspect, width / height);
      }
      gl.useProgram(field.handle);
      gl.uniform2f(field.uniforms.uFieldSize, fieldWidth, fieldHeight);
      gl.uniform4f(field.uniforms.uUpper, ...layout.upper);
      gl.uniform4f(field.uniforms.uLower, ...layout.lower);
      gl.uniform2f(field.uniforms.uDensity, ...layout.density);
      gl.useProgram(ink.handle);
      gl.uniform2f(ink.uniforms.uResolution, canvas.width, canvas.height);
      gl.uniform1f(ink.uniforms.uCell, layout.pixelSize * ratio);
      return true;
    },
    draw(time: number, pointer: Triple, pull: Pull) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.viewport(0, 0, fieldWidth, fieldHeight);
      gl.useProgram(field.handle);
      gl.uniform1f(field.uniforms.uTime, time);
      const progress = Math.min(1, time / settings.introSeconds);
      gl.uniform1f(field.uniforms.uIntro, progress * progress * (3 - 2 * progress));
      gl.uniform3f(field.uniforms.uPointer, ...pointer);
      gl.uniform4f(field.uniforms.uPull, ...pull);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(ink.handle);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose,
  };
}
