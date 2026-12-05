"use client";

import { useEffect, useRef, type RefObject } from "react";
import { createDitherRenderer, defaultSettings, type Box, type DitherSettings } from "./hero-dither/renderer";
import styles from "./HeroDither.module.css";

type ElementRef = RefObject<HTMLElement | null>;

type Props = {
  title: ElementRef;
  period: ElementRef;
  cue: ElementRef;
  settings?: DitherSettings;
};

function paddedBox(bounds: DOMRect, stage: DOMRect, insetX: number, insetY: number, right = bounds.right): Box {
  return [
    (bounds.left - stage.left - insetX) / stage.width,
    (bounds.top - stage.top - insetY) / stage.height,
    (right - stage.left + insetX) / stage.width,
    (bounds.bottom - stage.top + insetY) / stage.height,
  ];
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
    let pointer: [number, number, number] = [0.5, 0.5, 0];
    let destination: [number, number, number] = [0.5, 0.5, 0];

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
      const inkFree = paddedBox(titleBounds, bounds, titlePadding, 24, dot!.getBoundingClientRect().right);
      const [safeWidth, safeHeight] = settings.titleSafe;
      const titleBox: Box = [
        Math.min(inkFree[0], (1 - safeWidth) / 2),
        Math.min(inkFree[1], (1 - safeHeight) / 2),
        Math.max(inkFree[2], (1 + safeWidth) / 2),
        Math.max(inkFree[3], (1 + safeHeight) / 2),
      ];
      const cueBox = paddedBox(hint!.getBoundingClientRect(), bounds, 24, 18);
      return renderer!.resize({ width, height, layout: narrow ? settings.narrow : settings.wide, titleBox, cueBox });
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
      renderer.draw(time, pointer);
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
        destination[2] = 0;
        return;
      }
      if (pointer[2] < 0.01) pointer = [x, y, 0];
      destination = [x, y, 1];
    }

    function clearPointer() {
      destination[2] = 0;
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
