export type InkGlyph = {
  character: string;
  x: number;
  baseline: number;
  size: number;
  opacity: number;
};

export type InkTitle = {
  glyphs: InkGlyph[];
  font: string;
  color: string;
  right: number;
  letterSpacing: string;
  textRun?: string;
  native?: { element: HTMLElement; x: number; y: number; width: number; height: number };
};

type Dot = {
  glyph: number;
  x: number;
  y: number;
  interior: boolean;
  grain: number;
  delay: number;
  duration: number;
  driftX: number;
  driftY: number;
  bend: number;
};

type Position = { x: number; y: number; size: number; opacity: number };
type Particle = Position & { radius: number; velocityX: number; velocityY: number };
type Route = Position & { delay: number; speed: number; bendX: number; bendY: number; scanAt: number };
type Surface = { title: InkTitle; radii: Float32Array };
type Frame = { particles: Particle[]; surface: Surface | null };

const solidRadius = 0.89;
const dotRadius = 0.29;
const scanStart = 0.71;
const scanFinish = 0.97;
const scanFeather = 0.054;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const over = (a: number, b: number, value: number) => ease(clamp((value - a) / (b - a)));

function noise(x: number, y: number, glyph: number) {
  const grain = Math.sin(x * 123.7 + y * 87.1 + glyph * 37.9) * 43758.5453;
  return grain - Math.floor(grain);
}

const directions = Array.from({ length: 8 }, (_, index) => {
  const angle = index * Math.PI / 4;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

function makeDot(
  glyph: number, x: number, y: number, size: number, origin: number, baseline: number,
  column: number, row: number, alphaAt: (x: number, y: number) => number,
): Dot {
  const localX = (x - origin) / size;
  const localY = (y - baseline) / size;
  const interior = alphaAt(x, y) >= 88;
  const grain = noise(column, row, glyph);
  const variation = noise(column + 13, row - 19, glyph);
  const wave = 0.5 + 0.5 * Math.sin(localX * 10 + localY * 7 + glyph * 1.62);
  const delayed = 0.65 * wave + 0.35 * grain;
  const duration = 0.39 + 0.18 * (0.6 * variation + 0.4 * wave);
  const angle = variation * Math.PI * 2;
  const drift = lerp(0.015, 0.037, grain);
  let driftX = Math.cos(angle) * drift;
  let driftY = Math.sin(angle) * drift;

  // A subset of real ink samples drifts beyond its nearest contour.
  if (interior && noise(column - 9, row + 7, glyph) < 0.23) {
    let distance = size * 0.12;
    let outward = directions[Math.floor(variation * directions.length)];
    const increment = Math.max(1, size * 0.012);
    for (const direction of directions) {
      for (let at = increment; at < distance; at += increment) {
        if (alphaAt(x + direction[0] * at, y + direction[1] * at) < 32) {
          distance = at;
          outward = direction;
          break;
        }
      }
    }
    const detached = distance / size + lerp(0.026, 0.082, variation);
    driftX = outward[0] * detached;
    driftY = outward[1] * detached;
  }

  return {
    glyph, x: localX, y: localY, interior, grain,
    delay: 0.11 + 0.21 * delayed, duration, driftX, driftY,
    bend: 0.165 * (0.7 * (wave * 2 - 1) + 0.3 * (variation * 2 - 1)),
  };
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
    function alphaAt(x: number, y: number) {
      const px = Math.floor(x);
      const py = Math.floor(y);
      return px >= 0 && px < width && py >= 0 && py < height ? pixels[(py * width + px) * 4 + 3] : 0;
    }

    const rowHeight = pitch * Math.sqrt(3) / 2;
    const reach = Math.ceil(pitch * solidRadius);
    for (let row = 0; row * rowHeight < height; row++) {
      for (let column = 0; column * pitch < width; column++) {
        const x = (column + (row % 2) * 0.5) * pitch;
        const y = row * rowHeight;
        let ink = false;
        // The extra cells at the contour are only used to finish the solid stencil.
        for (let py = Math.floor(y) - reach; py <= y + reach && !ink; py++) {
          for (let px = Math.floor(x) - reach; px <= x + reach; px++) {
            if (alphaAt(px, py) > 16) {
              ink = true;
              break;
            }
          }
        }
        if (ink) dots.push(makeDot(index, x, y, size, origin, baseline, column, row, alphaAt));
      }
    }
  }
  return dots;
}

function positionOf(title: InkTitle, dot: Dot): Position {
  const glyph = title.glyphs[dot.glyph];
  return {
    x: glyph.x + dot.x * glyph.size,
    y: glyph.baseline + dot.y * glyph.size,
    size: glyph.size,
    opacity: glyph.opacity,
  };
}

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  if (radius <= 0.02) return;
  context.moveTo(x + radius, y);
  context.arc(x, y, radius, 0, Math.PI * 2);
}

function routeTo(dot: Dot, start: Particle, title: InkTitle, interrupted: boolean, width: number): Route {
  const target = positionOf(title, dot);
  const dx = target.x - start.x;
  const dy = target.y - start.y;
  const distance = Math.hypot(dx, dy) || 1;
  // Let the front lean across the cap height and bend differently through each glyph.
  const height = -dot.y;
  const contour = 0.75 * (height - 0.34) + 0.11 * Math.sin(height * 5 + dot.glyph * 0.61);
  const grain = 0.038 * (dot.grain - 0.5);
  return {
    ...target,
    delay: interrupted ? dot.delay * 0.56 : dot.delay,
    speed: 1 / dot.duration,
    bendX: -dot.bend * dy / distance,
    bendY: dot.bend * dx / distance - 0.045,
    scanAt: (target.x - title.glyphs[0].x + target.size * (contour + grain)) / width,
  };
}

function travelParticle(
  dot: Dot, start: Particle, target: Route, pose: Particle,
  progress: number, elapsed: number, time: number, tangent: number, settled: number,
) {
  const travel = ease(time);
  const drift = over(0.025, target.delay + 0.06, progress) * (1 - over(0.08, 0.68, time));
  const offAxis = Math.sin(Math.PI * travel) ** 2;
  const size = lerp(start.size, target.size, travel);
  const x = lerp(start.x, target.x, travel) + (drift * dot.driftX + offAxis * target.bendX) * size
    + start.velocityX * tangent;
  const y = lerp(start.y, target.y, travel) + (drift * dot.driftY + offAxis * target.bendY) * size
    + start.velocityY * tangent;

  if (elapsed > 0) {
    pose.velocityX = (x - pose.x) / elapsed;
    pose.velocityY = (y - pose.y) / elapsed;
  }
  pose.x = x;
  pose.y = y;
  pose.size = size;
  pose.opacity = lerp(start.opacity, target.opacity, over(0.09, 0.78, progress));
  const emerge = over(0.035 + dot.grain * 0.035, 0.18 + dot.grain * 0.055, progress);
  pose.radius = lerp(start.radius, dotRadius + dot.grain * 0.064, emerge) * Math.sqrt(1 - settled);
}

export function createInkTransition(canvas: HTMLCanvasElement) {
  const ink = canvas.getContext("2d");
  const material = document.createElement("canvas").getContext("2d");
  const stencil = document.createElement("canvas").getContext("2d");
  const titleMask = document.createElement("canvas").getContext("2d");
  const sampler = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ink || !material || !stencil || !sampler) return null;

  let cache: { font: string; size: number; step: number; dots: Dot[] } | undefined;
  let stencilTitle: InkTitle | null = null;
  let maskedTitle: HTMLElement | undefined;
  let hover: {
    title: InkTitle;
    frame: Frame;
    positions: Position[];
    dots: Dot[];
    step: number;
    width: number;
    height: number;
  } | undefined;
  let scene: {
    title: InkTitle;
    origin: Frame;
    step: number;
    dots: Dot[];
    targets: Route[];
    scanRange: readonly [number, number];
    frame: Frame;
    surfaceRadii: Float32Array;
    width: number;
    height: number;
    interrupted: boolean;
    progress: number;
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
    const visibleFrame = previous ?? hover;
    const previousWidth = canvas.width;
    const previousHeight = canvas.height;
    const { step, dots } = previous ?? hover ?? prepare(
      from.glyphs[0].size > to.glyphs[0].size ? from : to,
      bounds.width,
    );
    const origin = previous?.frame ?? hover?.frame ?? {
      particles: dots.map(dot => ({ ...positionOf(from, dot), radius: 0, velocityX: 0, velocityY: 0 })),
      surface: { title: from, radii: new Float32Array(dots.length).fill(solidRadius) },
    };
    hover = undefined;
    const { width, height } = bounds;
    resizeSurfaces(width, height);
    const scanWidth = to.right - to.glyphs[0].x;
    const targets = dots.map((dot, index) => routeTo(dot, origin.particles[index], to, reversed, scanWidth));
    const thresholds = targets.map(target => target.scanAt);
    const scanRange = [Math.min(...thresholds) - scanFeather, Math.max(...thresholds) + scanFeather] as const;
    const surfaceRadii = new Float32Array(dots.length);
    if (origin.surface) surfaceRadii.set(origin.surface.radii);
    scene = {
      title: to, origin, step, dots, width, height, interrupted: reversed, progress: 0,
      targets, scanRange,
      frame: {
        particles: origin.particles.map(particle => ({ ...particle })),
        surface: origin.surface ? { title: origin.surface.title, radii: surfaceRadii } : null,
      },
      surfaceRadii,
    };
    return visibleFrame?.width === width && visibleFrame.height === height &&
      canvas.width === previousWidth && canvas.height === previousHeight;
  }

  function resizeSurfaces(width: number, height: number) {
    const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2_100_000 / (width * height)));
    const pixelWidth = Math.max(1, Math.round(width * scale));
    const pixelHeight = Math.max(1, Math.round(height * scale));
    for (const context of [ink!, material!, stencil!]) {
      if (context.canvas.width !== pixelWidth || context.canvas.height !== pixelHeight) {
        context.canvas.width = pixelWidth;
        context.canvas.height = pixelHeight;
      }
      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    }
    stencilTitle = null;
  }

  function drawStencil(title: InkTitle, width: number, height: number) {
    if (stencilTitle === title) return;
    stencilTitle = title;
    const context = stencil!;
    context.clearRect(0, 0, width, height);
    context.fillStyle = title.color;
    if (title.textRun && "letterSpacing" in context) {
      const first = title.glyphs[0];
      context.font = `400 ${first.size}px ${title.font}`;
      context.letterSpacing = title.letterSpacing;
      context.fillText(title.textRun, first.x, first.baseline);
      context.letterSpacing = "0px";
      return;
    }
    for (const glyph of title.glyphs) {
      if (glyph.opacity === 0) continue;
      context.globalAlpha = glyph.opacity;
      context.font = `400 ${glyph.size}px ${title.font}`;
      context.fillText(glyph.character, glyph.x, glyph.baseline);
    }
    context.globalAlpha = 1;
  }

  function finishSurface(title: InkTitle, width: number, height: number) {
    drawStencil(title, width, height);
    const paint = material!;
    paint.fill();
    paint.globalCompositeOperation = "destination-in";
    paint.drawImage(stencil!.canvas, 0, 0, width, height);
    paint.globalCompositeOperation = "source-over";
    ink!.drawImage(paint.canvas, 0, 0, width, height);
  }

  function beginHover(title: InkTitle, bounds: DOMRect) {
    const { width, height } = bounds;
    const { step, dots } = prepare(title, width);
    const positions = dots.map(dot => positionOf(title, dot));
    resizeSurfaces(width, height);
    hover = {
      title, positions, dots, step, width, height,
      frame: {
        particles: positions.map(position => ({ ...position, radius: 0, velocityX: 0, velocityY: 0 })),
        surface: { title, radii: new Float32Array(dots.length).fill(solidRadius) },
      },
    };
  }

  function drawHover(x: number, y: number, strength: number) {
    if (!hover) return;
    const { title, frame, positions, dots, step, width, height } = hover;
    const context = ink!;
    const paint = material!;
    const surface = frame.surface!;
    context.clearRect(0, 0, width, height);
    paint.clearRect(0, 0, width, height);
    context.fillStyle = paint.fillStyle = title.color;
    context.beginPath();
    paint.beginPath();
    for (let index = 0; index < dots.length; index++) {
      const dot = dots[index];
      const { x: baseX, y: baseY, size } = positions[index];
      const distance = Math.hypot((baseX - x) / (size * 1.08), (baseY - y) / (size * 0.78));
      const influence = strength * (1 - over(0.10, 1, distance));
      const radius = lerp(solidRadius, 0.26 + 0.17 * dot.grain, Math.sqrt(influence));
      surface.radii[index] = radius;
      circle(paint, baseX, baseY, radius * step * size);
      if (!dot.interior) continue;
      const pose = frame.particles[index];
      pose.x = baseX + dot.driftX * influence * size * 0.52;
      pose.y = baseY + dot.driftY * influence * size * 0.52;
      pose.radius = over(0.24, 1, influence) * (dotRadius - 0.075 + 0.08 * dot.grain);
      circle(context, pose.x, pose.y, pose.radius * step * size * Math.sqrt(pose.opacity));
    }
    context.fill();
    finishSurface(title, width, height);
  }

  function endHover() {
    hover = undefined;
  }

  function clearNativeSurface() {
    if (!maskedTitle) return;
    maskedTitle.removeAttribute("data-ink-mask");
    maskedTitle.style.removeProperty("mask");
    maskedTitle.style.removeProperty("mask-clip");
    maskedTitle = undefined;
  }

  function nativeSurfaceFor(title: InkTitle) {
    const native = titleMask && CSS.supports("mask-image", "linear-gradient(black, black)") ? title.native : undefined;
    if (!native) {
      clearNativeSurface();
      return null;
    }
    const { element } = native;
    if (maskedTitle !== element) {
      clearNativeSurface();
      maskedTitle = element;
      element.setAttribute("data-ink-mask", "");
    }
    return native;
  }

  function paintNativeSurface(title: InkTitle) {
    const native = nativeSurfaceFor(title);
    if (!native) return null;
    const { element, x, y, width, height } = native;
    const context = titleMask!;
    const padding = 4;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const maskWidth = width + padding * 2;
    const maskHeight = height + padding * 2;
    const pixelWidth = Math.ceil(maskWidth * scale);
    const pixelHeight = Math.ceil(maskHeight * scale);
    if (context.canvas.width !== pixelWidth || context.canvas.height !== pixelHeight) {
      context.canvas.width = pixelWidth;
      context.canvas.height = pixelHeight;
    }
    const scaleX = pixelWidth / maskWidth;
    const scaleY = pixelHeight / maskHeight;
    context.setTransform(scaleX, 0, 0, scaleY, (padding - x) * scaleX, (padding - y) * scaleY);
    context.clearRect(x - padding, y - padding, maskWidth, maskHeight);
    context.fillStyle = "black";
    context.beginPath();
    return {
      context,
      apply() {
        context.fill();
        element.style.mask = `url("${context.canvas.toDataURL()}") ${-padding}px ${-padding}px / ${maskWidth}px ${maskHeight}px no-repeat`;
        element.style.maskClip = "no-clip";
      },
    };
  }

  function draw(progress: number) {
    if (!scene) return;
    const { title, origin, targets, scanRange, dots, step, frame, width, height, interrupted, surfaceRadii } = scene;
    const previousProgress = scene.progress;
    const elapsed = progress - previousProgress;
    scene.progress = progress;
    const context = ink!;
    const paint = material!;
    const scan = clamp((progress - scanStart) / (scanFinish - scanStart)) ** 3;
    const front = lerp(scanRange[0], scanRange[1], scan);
    const replacing = progress > scanStart;
    const reassembly = over(0.54, 0.66, progress);
    const surfaceTitle = reassembly > 0 ? title : progress < 0.29 ? origin.surface?.title : undefined;
    const tangent = interrupted ? progress * (1 - over(0, 0.19, progress)) * 0.45 : 0;

    context.clearRect(0, 0, width, height);
    if (progress >= scanFinish) {
      const native = nativeSurfaceFor(title);
      if (native) {
        native.element.style.removeProperty("mask");
        native.element.style.removeProperty("mask-clip");
      } else {
        drawStencil(title, width, height);
        context.drawImage(stencil!.canvas, 0, 0, width, height);
      }
      if (previousProgress < scanFinish) {
        for (const [index, target] of targets.entries()) {
          frame.particles[index] = { ...target, radius: 0, velocityX: 0, velocityY: 0 };
        }
        surfaceRadii.fill(solidRadius);
        frame.surface = { title, radii: surfaceRadii };
      }
      return;
    }
    context.fillStyle = title.color;
    context.beginPath();
    const nativeSurface = surfaceTitle ? paintNativeSurface(surfaceTitle) : null;
    if (!surfaceTitle) clearNativeSurface();
    if (surfaceTitle && !nativeSurface) {
      paint.clearRect(0, 0, width, height);
      paint.fillStyle = title.color;
      paint.beginPath();
    }

    for (let index = 0; index < dots.length; index++) {
      const dot = dots[index];
      const target = targets[index];
      const time = clamp((progress - target.delay) * target.speed);
      const arrived = over(0.88, 1, time);
      const settled = reassembly * arrived;
      const fill = replacing ? over(-scanFeather, scanFeather, front - target.scanAt) * arrived : 0;
      if (dot.interior) {
        const pose = frame.particles[index];
        travelParticle(dot, origin.particles[index], target, pose, progress, elapsed, time, tangent, settled);
        circle(context, pose.x, pose.y, pose.radius * step * pose.size * Math.sqrt(pose.opacity));
      }
      if (!surfaceTitle) continue;
      const dissolve = over(dot.grain * 0.055, 0.19 + dot.grain * 0.09, progress);
      // Settled dots and the solid finish share the same outline, including the thin serifs.
      const settledRadius = (0.35 + 0.06 * dot.grain) * Math.sqrt(settled);
      const radius = reassembly > 0
        ? lerp(settledRadius, solidRadius, Math.sqrt(fill))
        : origin.surface!.radii[index] * (1 - dissolve);
      surfaceRadii[index] = radius;
      const glyph = surfaceTitle.glyphs[dot.glyph];
      circle(nativeSurface?.context ?? paint,
        glyph.x + dot.x * glyph.size, glyph.baseline + dot.y * glyph.size, radius * step * glyph.size);
    }
    context.fill();
    if (surfaceTitle !== frame.surface?.title) {
      frame.surface = surfaceTitle ? { title: surfaceTitle, radii: surfaceRadii } : null;
    }
    if (nativeSurface) nativeSurface.apply();
    else if (surfaceTitle) finishSurface(surfaceTitle, width, height);
  }

  return { prepare, begin, draw, beginHover, drawHover, endHover, clearNativeSurface };
}
