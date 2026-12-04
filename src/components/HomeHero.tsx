"use client";

import { useEffect, useRef } from "react";
import styles from "./HomeHero.module.css";

const name = "Qiyuan Cai";
const gestureThreshold = 12;
const returnThreshold = 18;
const wheelPause = 95;
const motionDuration = 340;

const rainColumns = [
  "01 A3 0F 11 E2 00 8C B7 1D 00 2F A1 82 04",
  "cf 7b 00 10 ae 5c 28 7d 00 8e 13 99 da 6f",
  "010 101 011 000 100 001 010 111 001 100 011",
  "0x4 1c7 60a 2f0 000 f3a 9ab 204 d38 001 22f",
  "46 32 bb 1a df 00 87 11 5e 24 c8 56 0a 10",
  "A9 7C 00 3D EA F2 20 1B 06 8F 51 77 0C D2",
  "mov r02 cmp r04 add r01 nop ret ldr r10 nop",
  "101 110 000 011 101 100 010 001 110 001 000",
  "19 a5 02 7f 30 8e 4d 00 20 5b 03 1f aa 71",
  "9D 21 04 0A D1 8E 12 4C 7F 31 30 AB 77 00",
];

type Phase = "initial" | "opening" | "entering" | "profile" | "returning";

export default function HomeHero() {
  const hero = useRef<HTMLElement>(null);
  const profile = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const opening = useRef<HTMLDivElement>(null);
  const movingTitle = useRef<HTMLSpanElement>(null);
  const study = useRef<HTMLParagraphElement>(null);
  const project = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const section = hero.current;
    const content = profile.current;
    const heading = title.current;
    const stage = opening.current;
    const moving = movingTitle.current;
    const details = [study.current, project.current];
    const link = cue.current;
    const nextSections = section?.nextElementSibling;
    if (!section || !content || !heading || !stage || !moving || !link || !nextSections) return;

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let phase: Phase = "initial";
    let animations: Animation[] = [];
    let finishTimer = 0;
    let wheelGesture = {
      lastEvent: -Infinity,
      direction: 0,
      previousDelta: 0,
      peakDelta: 0,
      startedAtTop: false,
      consumed: false,
      upward: 0,
    };
    let touch: { x: number; y: number; startedAtTop: boolean; consumed: boolean } | null = null;
    let transitionKey: string | null = null;
    const atTop = () => window.scrollY <= 1;
    const transitioning = () => phase === "entering" || phase === "returning";

    function setPhase(next: Phase) {
      phase = next;
      section!.dataset.phase = next;
    }

    function settle(next: "opening" | "profile") {
      setPhase(next);
      window.clearTimeout(finishTimer);
      for (const animation of animations) animation.cancel();
      animations = [];
    }

    function transition(next: "opening" | "profile", focusHeading = false) {
      if (transitioning() || !atTop()) return;
      const enter = next === "profile";
      const sectionRect = section!.getBoundingClientRect();
      const headingRect = heading!.getBoundingClientRect();
      const openingHeight = stage!.offsetHeight;
      const profileHeight = content!.offsetHeight;
      const heightDifference = Math.max(0, openingHeight - profileHeight);
      const largeFont = parseFloat(getComputedStyle(moving!).fontSize);
      const smallFont = parseFloat(getComputedStyle(heading!).fontSize);
      // Measure once, then move the title and the sections using transforms.
      const centered = {
        transform: `translate(${sectionRect.width / 2}px, ${openingHeight / 2}px) scale(1)`,
      };
      const inlineX = headingRect.left - sectionRect.left + headingRect.width / 2;
      const inlineY = headingRect.top - sectionRect.top + headingRect.height / 2;
      const inline = {
        transform: `translate(${inlineX}px, ${inlineY}px) scale(${smallFont / largeFont})`,
      };
      const sectionOffset = { transform: `translateY(${enter ? heightDifference : -heightDifference}px)` };
      const timing = {
        duration: motionDuration,
        easing: "cubic-bezier(0.65, 0, 0.35, 1)",
        fill: "both",
      } as const;
      if (!enter) section!.dataset.replayed = "";
      setPhase(enter ? "entering" : "returning");
      animations = [
        moving!.animate(enter ? [centered, inline] : [inline, centered], timing),
        nextSections!.animate([sectionOffset, { transform: "translateY(0)" }], timing),
      ];
      for (const element of details) {
        if (!element) continue;
        animations.push(element.animate(
          enter ? [{ opacity: 0 }, { opacity: 0, offset: 0.36 }, { opacity: 1 }]
            : [{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }],
          timing,
        ));
      }

      const finish = () => {
        if (!transitioning()) return;
        settle(next);
        if (focusHeading) heading!.focus({ preventScroll: true });
      };
      animations[0].onfinish = finish;
      finishTimer = window.setTimeout(finish, motionDuration + 100);
    }

    function skipOpening() {
      if (phase !== "profile") settle("profile");
    }

    function wheel(event: WheelEvent) {
      if (preference.matches || event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const direction = Math.sign(event.deltaY);
      const delta = event.deltaMode === 0 ? Math.abs(event.deltaY) : returnThreshold;
      // Trackpads can report a decaying tail long after the user lifts their fingers.
      const renewedInput = delta >= returnThreshold
        && wheelGesture.previousDelta <= wheelGesture.peakDelta * 0.75
        && delta >= Math.max(wheelGesture.previousDelta * 1.8, wheelGesture.previousDelta + 8);
      const directionChanged = direction !== wheelGesture.direction && delta >= 6;
      const paused = delta >= 2 && event.timeStamp - wheelGesture.lastEvent > wheelPause;
      if (!wheelGesture.direction || directionChanged || paused || renewedInput) {
        wheelGesture = {
          lastEvent: event.timeStamp,
          direction,
          previousDelta: 0,
          peakDelta: 0,
          startedAtTop: atTop(),
          consumed: false,
          upward: 0,
        };
      }
      if (delta >= 2) wheelGesture.lastEvent = event.timeStamp;
      wheelGesture.previousDelta = delta;
      wheelGesture.peakDelta = Math.max(wheelGesture.peakDelta, delta);

      if (transitioning() || wheelGesture.consumed) {
        event.preventDefault();
        return;
      }
      if (phase === "opening") {
        event.preventDefault();
        if (event.deltaY > 0 && delta >= 2) {
          wheelGesture.consumed = true;
          transition("profile");
        }
      } else if (phase === "profile" && wheelGesture.startedAtTop && atTop() && event.deltaY < 0) {
        event.preventDefault();
        wheelGesture.upward += delta;
        if (wheelGesture.upward >= returnThreshold) {
          wheelGesture.consumed = true;
          transition("opening");
        }
      }
    }

    function touchStart(event: TouchEvent) {
      const point = event.touches[0];
      touch = event.touches.length === 1 && point
        ? { x: point.clientX, y: point.clientY, startedAtTop: atTop(), consumed: false }
        : null;
    }

    function touchMove(event: TouchEvent) {
      if (preference.matches || !touch || event.touches.length !== 1) return;
      if (transitioning() || touch.consumed) {
        event.preventDefault();
        return;
      }
      const point = event.touches[0];
      const vertical = touch.y - point.clientY;
      if (Math.abs(vertical) <= Math.abs(touch.x - point.clientX)) return;
      if (phase === "opening" || (phase === "profile" && touch.startedAtTop && atTop() && vertical < 0)) {
        event.preventDefault();
        if (phase === "opening" ? vertical >= gestureThreshold : vertical <= -returnThreshold) {
          touch.consumed = true;
          transition(phase === "opening" ? "profile" : "opening");
        }
      }
    }

    function keyboard(event: KeyboardEvent) {
      if (preference.matches || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (!event.repeat) transitionKey = null;
      if (event.repeat && event.key === transitionKey) {
        event.preventDefault();
        return;
      }
      if (event.key === "Escape") {
        skipOpening();
        return;
      }
      if (event.target instanceof HTMLElement && event.target.closest("a, button, input, select, textarea, [contenteditable]")) return;

      const down = event.key === "ArrowDown" || event.key === "PageDown" || (event.key === " " && !event.shiftKey);
      const up = event.key === "ArrowUp" || event.key === "PageUp" || (event.key === " " && event.shiftKey);
      if (event.key === "End") skipOpening();
      if (transitioning() && (down || up)) event.preventDefault();
      else if (phase === "opening" && down) {
        event.preventDefault();
        transitionKey = event.key;
        transition("profile", true);
      } else if (phase === "profile" && up && atTop() && !event.repeat) {
        event.preventDefault();
        transitionKey = event.key;
        transition("opening");
      }
    }

    function activateCue(event: MouseEvent) {
      if (preference.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      transition("profile", true);
    }

    function followAnchor() {
      if (location.hash && location.hash !== "#intro") skipOpening();
    }

    function prepareAnchor(event: MouseEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href^="#"]');
      if (anchor && anchor !== link && anchor.hash !== "#intro") skipOpening();
    }

    function checkPosition() {
      if (atTop()) return;
      wheelGesture.startedAtTop = false;
      if (touch) touch.startedAtTop = false;
      skipOpening();
    }

    function checkPreference() {
      if (preference.matches) skipOpening();
    }

    function resize() {
      if (phase === "entering") settle("profile");
      else if (phase === "returning") settle("opening");
    }

    const deepLink = location.hash && location.hash !== "#intro";
    setPhase(!preference.matches && !deepLink && atTop() ? "opening" : "profile");
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: false });
    window.addEventListener("keydown", keyboard);
    window.addEventListener("hashchange", followAnchor);
    window.addEventListener("click", prepareAnchor, true);
    window.addEventListener("scroll", checkPosition, { passive: true });
    window.addEventListener("resize", resize);
    preference.addEventListener("change", checkPreference);
    link.addEventListener("click", activateCue);

    return () => {
      settle("profile");
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("hashchange", followAnchor);
      window.removeEventListener("click", prepareAnchor, true);
      window.removeEventListener("scroll", checkPosition);
      window.removeEventListener("resize", resize);
      preference.removeEventListener("change", checkPreference);
      link.removeEventListener("click", activateCue);
    };
  }, []);

  return (
    <header className={styles.hero} id="intro" data-phase="initial" ref={hero}>
      <div className={styles.rain} aria-hidden="true">
        {rainColumns.map((column) => (
          <div className={styles.column} key={column}>
            {column.split(" ").map((token, index) => (
              <span key={index}>{token}</span>
            ))}
          </div>
        ))}
      </div>
      <div className={styles.opening} ref={opening}>
        <span className={styles.typedTitle} aria-hidden="true">
          {Array.from(name).map((letter, index) => (
            <span key={index} style={{ animationDelay: `${110 + index * 70}ms` }}>
              {letter}
            </span>
          ))}
        </span>
        <a className={styles.cue} href="#profile" ref={cue}>
          Scroll to explore
          <span className={styles.chevron} aria-hidden="true" />
        </a>
      </div>
      <span className={styles.movingTitle} aria-hidden="true" ref={movingTitle}>{name}</span>
      <div className="intro" id="profile" ref={profile}>
        <div>
          <h1 tabIndex={-1} ref={title}>{name}</h1>
          <p className="intro-study" ref={study}>
            Computer Science, Artificial Intelligence Specialization
            <br />
            @{" "}
            <a className="intro-university" href="https://uwaterloo.ca/">
              <span className="intro-university-shield" aria-hidden="true" />
              University of Waterloo
            </a>.
          </p>
        </div>
        <div className="intro-project" ref={project}>
          <p className="intro-project-label">Currently building</p>
          <a href="#sliplet">Sliplet <span aria-hidden="true">↗</span></a>
          <p>An iOS app for reading receipts on-device and splitting bills by item.</p>
        </div>
      </div>
    </header>
  );
}
