export type InkGlyph = {
  character: string;
  x: number;
  baseline: number;
  size: number;
  opacity: number;
};

type GlyphPose = InkGlyph & { velocityX: number; velocityY: number };

export type InkTitle = {
  glyphs: InkGlyph[];
  font: string;
  color: string;
  right: number;
};

type Dot = { glyph: number; x: number; y: number; grain: number };
type InkFrame = { poses: GlyphPose[]; radii: Float32Array };

const solidRadius = 0.89;
const dotRadius = 0.28;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const over = (a: number, b: number, value: number) => ease(clamp((value - a) / (b - a)));

function noise(x: number, y: number, glyph: number) {
  const grain = Math.sin(x * 123.7 + y * 87.1 + glyph * 37.9) * 43758.5453;
  return grain - Math.floor(grain);
}

function sampleDots(context: CanvasRenderingContext2D, title: InkTitle, step: number, size: number) {
  const dots: Dot[] = [];
  const pitch = step * size;
  for (const [index, { character }] of title.glyphs.entries()) {
    if (character === " ") continue;
    context.font = `400 ${size}px ${title.font}`;
    const metrics = context.measureText(character);
    const origin = Math.ceil(metrics.actualBoundingBoxLeft + pitch * 2);
    const baseline = Math.ceil(metrics.actualBoundingBoxAscent + pitch * 2);
    const width = Math.ceil(origin + metrics.actualBoundingBoxRight + pitch * 2);
    const height = Math.ceil(baseline + metrics.actualBoundingBoxDescent + pitch * 2);
    context.canvas.width = width;
    context.canvas.height = height;
    context.font = `400 ${size}px ${title.font}`;
    context.fillText(character, origin, baseline);
    const pixels = context.getImageData(0, 0, width, height).data;

    const rowHeight = pitch * Math.sqrt(3) / 2;
    const reach = Math.ceil(pitch * solidRadius);
    for (let row = 0; row * rowHeight < height; row++) {
      for (let column = 0; column * pitch < width; column++) {
        const x = (column + (row % 2) * 0.5) * pitch;
        const y = row * rowHeight;
        let ink = false;
        // Include cells just beyond a contour so the enlarged dots can fill its edge.
        for (let py = Math.max(0, Math.floor(y) - reach); py <= Math.min(height - 1, y + reach) && !ink; py++) {
          for (let px = Math.max(0, Math.floor(x) - reach); px <= Math.min(width - 1, x + reach); px++) {
            if (pixels[(py * width + px) * 4 + 3] > 16) {
              ink = true;
              break;
            }
          }
        }
        if (ink) dots.push({ glyph: index, x: (x - origin) / size, y: (y - baseline) / size, grain: noise(column, row, index) });
      }
    }
  }
  return dots;
}

export function createInkTransition(canvas: HTMLCanvasElement) {
  const ink = canvas.getContext("2d");
  const stencil = document.createElement("canvas").getContext("2d");
  const sampler = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ink || !stencil || !sampler) return null;

  let cache: { font: string; size: number; step: number; dots: Dot[] } | undefined;
  let scene: {
    title: InkTitle;
    origin: InkFrame;
    step: number;
    dots: Dot[];
    frame: InkFrame;
    width: number;
    height: number;
    reversal: boolean;
    scanStart: number;
    scanWidth: number;
  } | undefined;

  function prepare(landing: InkTitle, width: number) {
    const step = width < 640 ? 0.045 : 0.027;
    const size = Math.ceil(landing.glyphs[0].size);
    if (!cache || cache.font !== landing.font || cache.size !== size || cache.step !== step) {
      cache = { font: landing.font, size, step, dots: sampleDots(sampler!, landing, step, size) };
    }
    return cache;
  }

  function begin(from: InkTitle, to: InkTitle, reversed: boolean, bounds: DOMRect) {
    const previous = reversed ? scene : undefined;
    const { step, dots } = previous ?? prepare(
      from.glyphs[0].size > to.glyphs[0].size ? from : to,
      bounds.width,
    );
    const origin = previous?.frame ?? {
      poses: from.glyphs.map(glyph => ({ ...glyph, velocityX: 0, velocityY: 0 })),
      radii: new Float32Array(dots.length).fill(solidRadius),
    };
    const width = bounds.width;
    const height = bounds.height;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2_100_000 / (width * height)));
    const pixelWidth = Math.max(1, Math.round(width * scale));
    const pixelHeight = Math.max(1, Math.round(height * scale));
    for (const context of [ink!, stencil!]) {
      if (context.canvas.width !== pixelWidth || context.canvas.height !== pixelHeight) {
        context.canvas.width = pixelWidth;
        context.canvas.height = pixelHeight;
      }
      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    }
    const scanStart = to.glyphs[0].x;
    scene = {
      title: to, origin, step, dots, width, height, reversal: reversed,
      frame: { poses: origin.poses.map(pose => ({ ...pose })), radii: new Float32Array(dots.length) },
      scanStart, scanWidth: to.right - scanStart,
    };
  }

  function draw(progress: number) {
    if (!scene) return;
    const { title, origin, dots, step, frame, width, height, reversal, scanStart, scanWidth } = scene;
    const stencilContext = stencil!;
    const context = ink!;
    stencilContext.clearRect(0, 0, width, height);
    stencilContext.fillStyle = title.color;
    const transportStart = reversal ? 0 : 0.13;
    for (const [index, target] of title.glyphs.entries()) {
      const start = origin.poses[index];
      const pose = frame.poses[index];
      const delay = index / (title.glyphs.length - 1) * 0.036;
      const travel = clamp((progress - transportStart - delay) / (0.72 - transportStart - delay));
      const position = ease(travel);
      const arc = position * (1 - position);
      // Preserve a short tangent from the interrupted motion, then taper it out.
      const lead = progress * (1 - over(0, 0.21, progress));
      const x = lerp(start.x, target.x, position) + start.velocityX * lead * 0.42;
      const y = lerp(start.baseline, target.baseline, position) + start.velocityY * lead * 0.42
        + arc * (8 + index * 1.3);
      pose.velocityX = (x - pose.x) * 60;
      pose.velocityY = (y - pose.baseline) * 60;
      pose.x = x;
      pose.baseline = y;
      pose.size = lerp(start.size, target.size, position);
      pose.opacity = lerp(start.opacity, target.opacity,
        target.character === "." ? over(0.28, 0.76, progress) : over(0, 0.31, progress));
      stencilContext.globalAlpha = pose.opacity;
      stencilContext.font = `400 ${pose.size}px ${title.font}`;
      stencilContext.fillText(target.character, pose.x, pose.baseline);
    }
    stencilContext.globalAlpha = 1;

    context.clearRect(0, 0, width, height);
    if ((progress === 0 && !reversal) || progress >= 0.986) {
      frame.radii.fill(solidRadius);
      context.drawImage(stencilContext.canvas, 0, 0, width, height);
      return;
    }
    context.fillStyle = title.color;
    context.beginPath();
    const scan = lerp(-0.055, 1.055, over(0.69, 1, progress));
    const scanning = over(0.69, 0.73, progress);
    for (let index = 0; index < dots.length; index++) {
      const dot = dots[index];
      const pose = frame.poses[dot.glyph];
      const x = pose.x + dot.x * pose.size;
      const y = pose.baseline + dot.y * pose.size;
      const dissolve = over(0.018 + dot.grain * 0.065, 0.22 + dot.grain * 0.055, progress);
      const fill = scanning * over(-0.045, 0.045, scan - (x - scanStart) / scanWidth);
      const radius = lerp(lerp(origin.radii[index], dotRadius + dot.grain * 0.055, dissolve), solidRadius, fill);
      frame.radii[index] = radius;
      const r = radius * step * pose.size;
      context.moveTo(x + r, y);
      context.arc(x, y, r, 0, Math.PI * 2);
    }
    context.fill();
    context.globalCompositeOperation = "destination-in";
    context.drawImage(stencilContext.canvas, 0, 0, width, height);
    context.globalCompositeOperation = "source-over";
  }

  return { prepare, begin, draw };
}
