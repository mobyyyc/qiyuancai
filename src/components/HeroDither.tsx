"use client";

import { useEffect, useRef, type RefObject } from "react";
import { createDitherRenderer, defaultSettings, type DitherSettings, type Oval, type Point } from "./hero-dither/renderer";
import styles from "./HeroDither.module.css";

type ElementRef = RefObject<HTMLElement | null>;

type Props = {
  title: ElementRef;
  period: ElementRef;
  cue: ElementRef;
  settings?: DitherSettings;
};

function clearArea(bounds: DOMRect, stage: DOMRect, padding: Point, minimum: Point, right = bounds.right): Oval {
  const halfWidth = ((right - bounds.left) / 2 + padding[0]) / stage.width;
  const halfHeight = (bounds.height / 2 + padding[1]) / stage.height;
  const radiusX = Math.max(halfWidth, minimum[0] / 2);
  const radiusY = Math.max(halfHeight, minimum[1] / 2);
  // Expand the oval until its inner edge includes every corner of the padded text.
  const scale = Math.max(1, Math.hypot(halfWidth / radiusX, halfHeight / radiusY));
  return [
    ((bounds.left + right) / 2 - stage.left) / stage.width,
    (bounds.top + bounds.height / 2 - stage.top) / stage.height,
    radiusX * scale,
    radiusY * scale,
  ];
}

function edgeWeight(x: number, y: number, region: Oval, direction: number, outer: number) {
  const dx = Math.max(0, (x - region[0]) * direction / region[2]);
  const dy = Math.max(0, (y - region[1]) * direction / region[3]);
  const position = (dx + dy + 0.32 * dx * dy - outer * 0.88) / 0.32;
  return Math.max(0, 1 - position * position) ** 2;
}

function withinClearArea(x: number, y: number, oval: Oval) {
  return Math.hypot((x - oval[0]) / oval[2], (y - oval[1]) / oval[3]) < 1.08;
}

export default function HeroDither({ title, period, cue, settings = defaultSettings }: Props) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const surface = surfaceRef.current;
    const canvas = canvasRef.current;
    const stage = surface?.parentElement;
    const hero = stage?.parentElement;
    const heading = title.current;
    const dot = period.current;
    const hint = cue.current;
    if (!surface || !canvas || !stage || !hero || !heading || !dot || !hint) return;

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let renderer: ReturnType<typeof createDitherRenderer> = null;
    let frame = 0;
    let lastDraw = 0;
    let time = 0;
    let intersects = false;
    let dirty = true;
    let unavailable = false;
    let contextLost = false;
    let bounds = stage.getBoundingClientRect();
    let clearAreas: Oval[] = [];
    let pointer: [number, number, number] = [0.5, 0.5, 0];
    let destination: [number, number, number] = [0.5, 0.5, 0];
    const pull: [number, number, number, number] = [0.5, 0.5, 0, 1];
    let pullVelocity = 0;
    let pullWeight = 0;
    let pullCorner = 1;

    function active() {
      const phase = hero!.dataset.phase;
      return intersects && !document.hidden && !preference.matches && !unavailable && !contextLost
        && (phase === "opening" || phase === "entering" || phase === "returning");
    }

    function pause() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastDraw = 0;
      destination[2] = 0;
      pointer[2] = 0;
      pull[2] = 0;
      pullWeight = 0;
      pullVelocity = 0;
    }

    function schedule() {
      if (!active()) pause();
      else if (!frame) frame = requestAnimationFrame(draw);
    }

    function fallback() {
      surface!.dataset.fallback = "";
      delete canvas!.dataset.ready;
    }

    function resize() {
      bounds = stage!.getBoundingClientRect();
      const { width, height } = bounds;
      if (!width || !height) return false;

      const narrow = width < 640;
      const titleBounds = heading!.getBoundingClientRect();
      const titlePadding = narrow ? 13 : 26;
      const titleClear = clearArea(titleBounds, bounds, [titlePadding, 24], settings.titleSafe, dot!.getBoundingClientRect().right);
      const cueClear = clearArea(hint!.getBoundingClientRect(), bounds, [20, 16], [0, 0]);
      clearAreas = [titleClear, cueClear];
      return renderer!.resize({ width, height, layout: narrow ? settings.narrow : settings.wide, titleClear, cueClear });
    }

    function draw(now: number) {
      frame = 0;
      if (!active()) return;
      const interval = bounds.width < 640 ? 1000 / 24 : 1000 / 30;
      if (lastDraw && !dirty && now - lastDraw < interval - 1) {
        schedule();
        return;
      }

      renderer ??= createDitherRenderer(canvas!, settings);
      if (!renderer || (dirty && !resize())) {
        unavailable = true;
        renderer?.dispose();
        renderer = null;
        fallback();
        return;
      }
      dirty = false;

      const elapsed = lastDraw ? Math.min(now - lastDraw, 100) / 1000 : 0;
      time += elapsed;
      lastDraw = now;
      const blend = 1 - Math.exp(-elapsed / 0.18);
      pointer = [
        pointer[0] + (destination[0] - pointer[0]) * blend,
        pointer[1] + (destination[1] - pointer[1]) * blend,
        pointer[2] + (destination[2] - pointer[2]) * blend,
      ];
      if (pullWeight > 0) {
        if (pull[3] !== pullCorner || (Math.abs(pull[2]) < 0.01 && Math.abs(pullVelocity) < 0.01)) {
          pull[0] = destination[0];
          pull[1] = destination[1];
          pull[2] = 0;
          pull[3] = pullCorner;
          pullVelocity = 0;
        }
        const follow = 1 - Math.exp(-elapsed / 0.085);
        pull[0] += (destination[0] - pull[0]) * follow;
        pull[1] += (destination[1] - pull[1]) * follow;
      }
      // Keep the displaced edge anchored while the damped spring settles.
      const step = Math.min(elapsed, 0.05);
      pullVelocity = (pullVelocity + (pullWeight - pull[2]) * 164 * step) * Math.exp(-10 * step);
      pull[2] += pullVelocity * step;
      renderer.draw(time, pointer, pull);
      if (!canvas!.hasAttribute("data-ready")) {
        canvas!.dataset.ready = "";
        delete surface!.dataset.fallback;
      }
      schedule();
    }

    function move(event: PointerEvent) {
      if (event.pointerType !== "mouse" || !active()) return;
      const x = (event.clientX - bounds.left) / bounds.width;
      const y = (event.clientY - bounds.top) / bounds.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) {
        clearPointer();
        return;
      }
      if (pointer[2] < 0.01) pointer = [x, y, 0];
      destination = [x, y, 1];
      if (clearAreas.some((oval) => withinClearArea(x, y, oval))) {
        pullWeight = 0;
        return;
      }
      const layout = bounds.width < 640 ? settings.narrow : settings.wide;
      const upper = edgeWeight(x, y, layout.upper, 1, settings.falloff[1]);
      const lower = edgeWeight(x, y, layout.lower, -1, settings.falloff[1]);
      pullWeight = Math.max(upper, lower);
      pullCorner = upper >= lower ? 1 : -1;
    }

    function clearPointer() {
      destination[2] = 0;
      pullWeight = 0;
    }

    function loseContext(event: Event) {
      event.preventDefault();
      contextLost = true;
      renderer = null;
      pause();
      fallback();
    }

    function restoreContext() {
      contextLost = false;
      unavailable = false;
      dirty = true;
      schedule();
    }

    const intersection = new IntersectionObserver(([entry]) => {
      intersects = entry.isIntersecting;
      schedule();
    });
    intersection.observe(stage);

    const resizeObserver = new ResizeObserver(() => {
      dirty = true;
      schedule();
    });
    for (const target of [stage, heading, hint]) resizeObserver.observe(target);

    const mutations = new MutationObserver(schedule);
    mutations.observe(hero, { attributes: true, attributeFilter: ["data-phase"] });
    document.addEventListener("visibilitychange", schedule);
    preference.addEventListener("change", schedule);
    stage.addEventListener("pointermove", move, { passive: true });
    stage.addEventListener("pointerleave", clearPointer);
    window.addEventListener("blur", clearPointer);
    canvas.addEventListener("webglcontextlost", loseContext);
    canvas.addEventListener("webglcontextrestored", restoreContext);

    return () => {
      pause();
      renderer?.dispose();
      intersection.disconnect();
      resizeObserver.disconnect();
      mutations.disconnect();
      document.removeEventListener("visibilitychange", schedule);
      preference.removeEventListener("change", schedule);
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", clearPointer);
      window.removeEventListener("blur", clearPointer);
      canvas.removeEventListener("webglcontextlost", loseContext);
      canvas.removeEventListener("webglcontextrestored", restoreContext);
      delete canvas.dataset.ready;
      delete surface.dataset.fallback;
    };
  }, [title, period, cue, settings]);

  return (
    <div className={styles.surface} ref={surfaceRef} aria-hidden="true">
      <canvas className={styles.ink} ref={canvasRef} />
    </div>
  );
}
