"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import styles from "./HomeHero.module.css";

const name = "Qiyuan Cai";
const gestureThreshold = 12;
const wheelPause = 80;
const motionDuration = 360;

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

function CodeRain({ className }: { className: string }) {
  return (
    <div className={`${styles.rain} ${className}`} aria-hidden="true">
      {rainColumns.map((column) => (
        <div className={styles.column} key={column}>
          {column.split(" ").map((token, index) => <span key={index}>{token}</span>)}
        </div>
      ))}
    </div>
  );
}

export default function HomeHero() {
  const hero = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const opening = useRef<HTMLDivElement>(null);
  const typingTitle = useRef<HTMLSpanElement>(null);
  const typedPeriod = useRef<HTMLSpanElement>(null);
  const typingCaret = useRef<HTMLSpanElement>(null);
  const movingTitle = useRef<HTMLSpanElement>(null);
  const movingPeriod = useRef<HTMLSpanElement>(null);
  const cue = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const section = hero.current;
    const heading = title.current;
    const stage = opening.current;
    const typing = typingTitle.current;
    const typedDot = typedPeriod.current;
    const caret = typingCaret.current;
    const moving = movingTitle.current;
    const movingDot = movingPeriod.current;
    const link = cue.current;
    if (!section || !heading || !stage || !typing || !typedDot || !caret || !moving || !movingDot || !link) return;

    const letters = Array.from(typing.querySelectorAll(`.${styles.typedLetter}`));
    const revealTargets = section.closest(".site")?.querySelectorAll("[data-intro-reveal]");
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let phase: Phase = "initial";
    let animations: Animation[] = [];
    let wheelIsBlocking = false;
    let discardWheelTail = false;
    let wheelGesture = {
      lastInput: -Infinity,
      direction: 0,
      peak: 0,
      trough: Infinity,
      startedAtTop: false,
      distance: 0,
    };
    let touch: { x: number; y: number; startedAtTop: boolean; handled: boolean } | null = null;
    let transitionKey: string | null = null;
    const atTop = () => window.scrollY <= 1;
    let wasAtTop = atTop();
    let reachedTopAt = -Infinity;
    const isAnimating = () => phase === "entering" || phase === "returning";
    const holdsScroll = () => phase === "opening" || isAnimating();
    const needsBlockingWheel = () => holdsScroll() || discardWheelTail;

    function restoreTop() {
      if (window.scrollY !== 0) window.scrollTo({ top: 0, behavior: "instant" });
    }

    function updateWheelListener() {
      window.removeEventListener("wheel", wheel);
      wheelIsBlocking = needsBlockingWheel();
      if (!preference.matches) window.addEventListener("wheel", wheel, { passive: !wheelIsBlocking });
    }

    function setPhase(next: Phase) {
      phase = next;
      section!.dataset.phase = next;
      if (wheelIsBlocking !== needsBlockingWheel()) updateWheelListener();
    }

    function settle(next: "opening" | "profile") {
      setPhase(next);
      for (const animation of animations) {
        animation.onfinish = null;
        animation.cancel();
      }
      animations = [];
    }

    function transition(next: "opening" | "profile", focusHeading = false) {
      if (!atTop()) return;
      const enter = next === "profile";
      if (phase !== (enter ? "opening" : "profile")) return;

      const bounds = heading!.getBoundingClientRect();
      const cover = stage!.getBoundingClientRect();
      const visibleContent = Array.from(revealTargets ?? []).filter((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.height > 0 && bounds.top < cover.bottom;
      });
      const largeFont = parseFloat(getComputedStyle(moving!).fontSize);
      const smallFont = parseFloat(getComputedStyle(heading!).fontSize);
      const periodOpacity = Number(getComputedStyle(typedDot!).opacity);
      const centerX = cover.left + cover.width / 2 - (bounds.left + bounds.width / 2);
      const centerY = cover.top + cover.height / 2 - (bounds.top + bounds.height / 2);
      const centered = { transform: `translate(${centerX}px, ${centerY}px) scale(1)` };
      const inline = { transform: `scale(${smallFont / largeFont})` };
      const timing = {
        duration: motionDuration,
        easing: "cubic-bezier(0.65, 0, 0.35, 1)",
        fill: "both",
      } as const;

      if (!enter) section!.dataset.replayed = "";
      setPhase(enter ? "entering" : "returning");
      const fadeIn = [{ opacity: 0 }, { opacity: 1 }];
      const fadeOut = [{ opacity: 1 }, { opacity: 0 }];
      const below = { opacity: 0, translate: "0 1.25rem" };
      const inPlace = { opacity: 1, translate: "0 0" };
      animations = [
        moving!.animate(enter ? [centered, inline] : [inline, centered], timing),
        movingDot!.animate(enter ? [{ opacity: periodOpacity }, { opacity: 0 }] : fadeIn, timing),
        stage!.animate(enter ? fadeOut : fadeIn, timing),
        ...visibleContent.map((element) => element.animate(enter ? [below, inPlace] : [inPlace, below], timing)),
      ];
      animations[0].onfinish = () => {
        restoreTop();
        settle(next);
        if (focusHeading && atTop()) heading!.focus({ preventScroll: true });
      };
    }

    function releaseWheelTail() {
      if (!discardWheelTail) return;
      discardWheelTail = false;
      if (wheelIsBlocking !== needsBlockingWheel()) updateWheelListener();
    }

    function skipOpening() {
      if (phase !== "profile") settle("profile");
      releaseWheelTail();
    }

    function wheel(event: WheelEvent) {
      if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

      const direction = Math.sign(event.deltaY);
      const delta = event.deltaMode === 0 ? Math.abs(event.deltaY) : gestureThreshold;
      const { lastInput, peak, trough } = wheelGesture;
      const changesDirection = direction !== wheelGesture.direction && delta >= 2;
      // Momentum decays. A renewed rise after a trough is a fresh swipe even with no gap.
      const risesAgain = trough < peak * 0.75 && delta >= Math.max(3, trough + 2, trough * 1.4);
      const startsGesture = changesDirection || risesAgain || (delta >= 2 && event.timeStamp - lastInput > wheelPause);
      if (startsGesture) {
        // Native scrolling can reach the top before the passive wheel listener runs.
        const startedAtTop = wasAtTop && atTop() && event.timeStamp > reachedTopAt;
        wheelGesture = { lastInput: event.timeStamp, direction, peak: delta, trough: delta, startedAtTop, distance: 0 };
      } else if (direction === wheelGesture.direction) {
        if (delta >= 2) wheelGesture.lastInput = event.timeStamp;
        if (delta > peak) {
          wheelGesture.peak = delta;
          wheelGesture.trough = delta;
        } else {
          wheelGesture.trough = Math.min(trough, delta);
        }
      }

      if (holdsScroll()) {
        event.preventDefault();
        if (direction > 0) {
          discardWheelTail = true;
          if (phase === "opening" && delta >= 2) {
            restoreTop();
            transition("profile");
          }
        }
        return;
      }

      if (discardWheelTail) {
        if (startsGesture) {
          // WebKit can keep the native wheel transaction latched to the opening.
          // Apply the first renewed delta here, then give the rest back to the browser.
          const takingOver = direction > 0 && event.cancelable;
          if (takingOver) event.preventDefault();
          releaseWheelTail();
          if (takingOver) {
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
            window.scrollBy({ top: event.deltaY * unit, behavior: "instant" });
            return;
          }
        } else if (direction > 0) {
          // The page is unlocked. Discard only packets from the interrupted swipe.
          event.preventDefault();
          return;
        }
      }

      if (phase === "profile" && atTop() && wheelGesture.startedAtTop && wheelGesture.direction < 0 && direction < 0) {
        wheelGesture.distance += delta;
        if (wheelGesture.distance >= 6) transition("opening");
      }
    }

    function touchStart(event: TouchEvent) {
      if (preference.matches) return;
      const point = event.touches[0];
      if (event.touches.length !== 1 || !point) {
        touch = null;
        return;
      }
      touch = { x: point.clientX, y: point.clientY, startedAtTop: atTop(), handled: false };
    }

    function touchMove(event: TouchEvent) {
      if (!touch || touch.handled || event.touches.length !== 1) return;
      const point = event.touches[0];
      const vertical = touch.y - point.clientY;
      if (Math.abs(vertical) <= Math.abs(touch.x - point.clientX)) return;
      if (phase === "opening" && vertical >= gestureThreshold) {
        touch.handled = true;
        transition("profile");
      } else if (phase === "profile" && touch.startedAtTop && atTop() && vertical <= -gestureThreshold) {
        touch.handled = true;
        transition("opening");
      }
    }

    function keyboard(event: KeyboardEvent) {
      if (preference.matches || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      if (!event.repeat) transitionKey = null;
      if (event.repeat && event.key === transitionKey) {
        event.preventDefault();
        return;
      }
      if (event.key === "Escape" || event.key === "End") skipOpening();
      if (event.target instanceof HTMLElement && event.target.closest("a, button, input, select, textarea, [contenteditable]")) return;

      const down = event.key === "ArrowDown" || event.key === "PageDown" || (event.key === " " && !event.shiftKey);
      const up = event.key === "ArrowUp" || event.key === "PageUp" || (event.key === " " && event.shiftKey);
      if (isAnimating() && (down || up)) {
        event.preventDefault();
      } else if (phase === "opening" && down) {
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
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      transition("profile", true);
    }

    function followAnchor() {
      if (location.hash && location.hash !== "#intro") skipOpening();
    }

    function prepareAnchor(event: MouseEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href^="#"]');
      if (anchor && anchor !== link) skipOpening();
    }

    function revealFocus(event: FocusEvent) {
      if (event.target !== link) skipOpening();
    }

    function checkPosition() {
      if (atTop()) {
        if (!wasAtTop) reachedTopAt = performance.now();
        wasAtTop = true;
        return;
      }
      if (holdsScroll()) {
        // WebKit can deliver a native delta already queued before the lock took effect.
        restoreTop();
        return;
      }
      wasAtTop = false;
      wheelGesture.startedAtTop = false;
      if (touch) touch.startedAtTop = false;
      releaseWheelTail();
    }

    function checkPreference() {
      touch = null;
      if (preference.matches) skipOpening();
      updateWheelListener();
    }

    function positionCaret(event?: AnimationEvent) {
      if (phase !== "opening") return;
      const lastLetter = letters.findLast(
        (letter) => letter === event?.target || Number(getComputedStyle(letter).opacity) > 0,
      );
      if (!lastLetter) return;

      const bounds = typing!.getBoundingClientRect();
      if (!bounds.width) return;
      const offset = (lastLetter.getBoundingClientRect().right - bounds.left) / bounds.width * 100;
      caret!.style.insetInlineStart = `calc(${offset}% + 0.065em)`;
    }

    const deepLink = location.hash && location.hash !== "#intro";
    setPhase(!preference.matches && !deepLink && atTop() ? "opening" : "profile");
    positionCaret();
    typing.addEventListener("animationstart", positionCaret);
    updateWheelListener();
    window.addEventListener("touchstart", touchStart, { passive: true });
    window.addEventListener("touchmove", touchMove, { passive: true });
    window.addEventListener("keydown", keyboard);
    window.addEventListener("focusin", revealFocus);
    window.addEventListener("hashchange", followAnchor);
    window.addEventListener("click", prepareAnchor, true);
    window.addEventListener("scroll", checkPosition, { passive: true });
    preference.addEventListener("change", checkPreference);
    link.addEventListener("click", activateCue);

    return () => {
      skipOpening();
      typing.removeEventListener("animationstart", positionCaret);
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("touchstart", touchStart);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("focusin", revealFocus);
      window.removeEventListener("hashchange", followAnchor);
      window.removeEventListener("click", prepareAnchor, true);
      window.removeEventListener("scroll", checkPosition);
      preference.removeEventListener("change", checkPreference);
      link.removeEventListener("click", activateCue);
    };
  }, []);

  return (
    <header className={styles.hero} id="intro" data-phase="initial" ref={hero}>
      <CodeRain className={styles.profileRain} />
      <div className={styles.opening} ref={opening}>
        <CodeRain className={styles.openingRain} />
        <span className={styles.typedTitle} aria-hidden="true" ref={typingTitle} style={{ "--letter-count": name.length } as CSSProperties}>
          {Array.from(name).map((letter, index) => (
            <span className={styles.typedLetter} key={index} style={{ "--letter-index": index } as CSSProperties}>
              {letter}
            </span>
          ))}
          <span className={`${styles.typedLetter} ${styles.period}`} ref={typedPeriod} style={{ "--letter-index": name.length } as CSSProperties}>
            .
          </span>
          <span className={styles.caret} ref={typingCaret} />
        </span>
        <a className={styles.cue} href="#profile" ref={cue}>
          Scroll to explore
          <span className={styles.chevron} aria-hidden="true" />
        </a>
      </div>
      <div className="intro" id="profile">
        <div>
          <h1 tabIndex={-1} ref={title}>
            <span className={styles.titleText}>{name}</span>
            <span className={styles.movingTitle} aria-hidden="true" ref={movingTitle}>
              {name}<span className={styles.period} ref={movingPeriod}>.</span>
            </span>
          </h1>
          <p className="intro-study" data-intro-reveal="">
            Computer Science, Artificial Intelligence Specialization
            <br />
            @{" "}
            <a className="intro-university" href="https://uwaterloo.ca/">
              <span className="intro-university-shield" aria-hidden="true" />
              University of Waterloo
            </a>.
          </p>
        </div>
        <div className="intro-project" data-intro-reveal="">
          <p className="intro-project-label">Currently building</p>
          <a href="#sliplet">Sliplet <span aria-hidden="true">↗</span></a>
          <p>An iOS app for reading receipts on-device and splitting bills by item.</p>
        </div>
      </div>
    </header>
  );
}
