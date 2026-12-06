"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import HeroDither from "./HeroDither";
import styles from "./HomeHero.module.css";
import { createInkTransition, type InkTitle } from "./home-hero/ink-transition";
import { setupTitleHover } from "./home-hero/title-hover";

const name = "Qiyuan Cai";
const gestureThreshold = 12;
const wheelPause = 80;
const wheelTailIdle = 160;
const motionDuration = 1120;
type Destination = "opening" | "profile";

function titleGeometry(
  nodes: Text[], baseline: HTMLElement, title: HTMLElement, cover: DOMRect, period?: HTMLElement,
): InkTitle {
  const range = document.createRange();
  const { fontFamily, fontSize, letterSpacing, color } = getComputedStyle(title);
  const y = baseline.getBoundingClientRect().top - cover.top;
  const glyphs = nodes.flatMap(node => Array.from(node.data, (character, index) => {
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    return {
      character,
      x: range.getBoundingClientRect().left - cover.left,
      baseline: y,
      size: parseFloat(fontSize),
      opacity: period ? Number(getComputedStyle(node.parentElement!).opacity) : 1,
    };
  }));
  if (!period) {
    const last = glyphs[glyphs.length - 1];
    glyphs.push({ ...last, character: ".", x: title.getBoundingClientRect().right - cover.left, opacity: 0 });
  }
  const bounds = (period ?? title).getBoundingClientRect();
  const right = bounds.right - cover.left;
  const textRun = period ? undefined : nodes.map(node => node.data).join("");
  return { glyphs, font: fontFamily, color, right, letterSpacing, textRun };
}

type Phase = "initial" | "opening" | "entering" | "profile" | "returning";

export default function HomeHero() {
  const hero = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const opening = useRef<HTMLDivElement>(null);
  const typingTitle = useRef<HTMLSpanElement>(null);
  const typedPeriod = useRef<HTMLSpanElement>(null);
  const typingCaret = useRef<HTMLSpanElement>(null);
  const profileText = useRef<HTMLSpanElement>(null);
  const profileBaseline = useRef<HTMLSpanElement>(null);
  const landingBaseline = useRef<HTMLSpanElement>(null);
  const transportCanvas = useRef<HTMLCanvasElement>(null);
  const cue = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const section = hero.current;
    const heading = title.current;
    const stage = opening.current;
    const typing = typingTitle.current;
    const typedDot = typedPeriod.current;
    const caret = typingCaret.current;
    const text = profileText.current;
    const mainBaseline = profileBaseline.current;
    const openingBaseline = landingBaseline.current;
    const canvas = transportCanvas.current;
    const link = cue.current;
    if (!section || !heading || !stage || !typing || !typedDot || !caret || !text || !mainBaseline || !openingBaseline || !canvas || !link) return;

    const letters = Array.from(typing.querySelectorAll(`.${styles.typedLetter}`));
    const landingNodes = letters.map(letter => letter.firstChild as Text);
    const mainNodes = [text.firstChild as Text];
    const revealTargets = section.closest(".site")?.querySelectorAll("[data-intro-reveal]");
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let phase: Phase = "initial";
    let animations: Animation[] = [];
    let ink: ReturnType<typeof createInkTransition> = null;
    let frame = 0;
    let destination: Destination | null = null;
    let moveFocus = false;
    let finishAt = 0;
    let fontsReady = false;
    let mounted = true;
    const hover = setupTitleHover(stage, typing, typedDot, cover => {
      if (phase !== "opening" || preference.matches || !ink || Number(getComputedStyle(typedDot).opacity) < 0.995) {
        return null;
      }
      return { ink, title: titleGeometry(landingNodes, openingBaseline, typing, cover, typedDot) };
    }, visible => section.toggleAttribute("data-title-hover", visible));
    void document.fonts.ready.then(() => {
      if (!mounted) return;
      fontsReady = true;
      if (preference.matches) return;
      ink ??= createInkTransition(canvas);
      const cover = stage.getBoundingClientRect();
      ink?.prepare(titleGeometry(landingNodes, openingBaseline, typing, cover, typedDot), cover.width);
      hover.refresh();
    });
    let wheelIsBlocking = false;
    let discardWheelTail = false;
    let lastDiscardedWheelAt = -Infinity;
    let wheelTailTimer = 0;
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
      if (next !== "opening") hover.reset();
      link!.inert = next !== "opening";
      if (next === "profile" && discardWheelTail) scheduleWheelTailRelease();
      if (wheelIsBlocking !== needsBlockingWheel()) updateWheelListener();
    }

    function clearAnimation() {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const animation of animations) animation.cancel();
      animations = [];
    }

    function settle(next: Destination) {
      destination = null;
      setPhase(next);
      clearAnimation();
    }

    function transition(next: Destination, focusHeading = false, resize = false) {
      if (!atTop()) return;
      const enter = next === "profile";
      const interrupted = isAnimating();
      if (interrupted ? destination === next && !resize : phase !== (enter ? "opening" : "profile")) return;

      if (fontsReady && !ink) ink = createInkTransition(canvas!);
      if (!ink) {
        // The semantic headings remain available if typography or Canvas is unavailable.
        if (!enter) section!.dataset.replayed = "";
        settle(next);
        if (focusHeading) heading!.focus({ preventScroll: true });
        return;
      }

      const cover = stage!.getBoundingClientRect();
      const main = titleGeometry(mainNodes, mainBaseline!, text!, cover);
      const landing = titleGeometry(landingNodes, openingBaseline!, typing!, cover, typedDot!);
      const solidLanding = {
        ...landing,
        glyphs: landing.glyphs.map(glyph => ({ ...glyph, opacity: 1 })),
      };
      const keepCanvasFrame = ink.begin(enter ? landing : main, enter ? main : solidLanding, interrupted, cover);

      const stageOpacity = interrupted ? Number(getComputedStyle(stage!).opacity) : Number(enter);
      const content = Array.from(revealTargets ?? []).flatMap(element => {
        const bounds = element.getBoundingClientRect();
        if (bounds.height === 0 || bounds.top >= cover.bottom + 20) return [];
        const style = interrupted ? getComputedStyle(element) : null;
        return [{ element, opacity: style ? Number(style.opacity) : Number(!enter),
          translate: style?.translate || (enter ? "0 1.25rem" : "0 0") }];
      });

      const now = performance.now();
      const duration = resize ? Math.max(270, finishAt - now) : interrupted ? 860 : motionDuration;
      const timing = { duration, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "both" } as const;
      clearAnimation();
      moveFocus = focusHeading || (resize && moveFocus);
      destination = next;
      finishAt = now + duration;
      if (!enter) section!.dataset.replayed = "";
      if (!keepCanvasFrame) ink.draw(0);
      setPhase(enter ? "entering" : "returning");
      const stageEnd = { opacity: Number(!enter) };
      const stageMiddle = { opacity: enter ? 0.12 : 0.84, offset: enter ? 0.62 : 0.79 };
      const stageFrames = [{ opacity: stageOpacity }, ...(interrupted ? [] : [stageMiddle]), stageEnd];
      animations = [
        stage!.animate(stageFrames, timing),
        ...content.map(({ element, opacity, translate }) => element.animate([
          { opacity, translate },
          { opacity, translate, offset: enter ? 0.30 : 0.04 },
          { opacity: Number(enter), translate: enter ? "0 0" : "0 1.25rem" },
        ], timing)),
      ];
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 0;
      }

      function render(time: number) {
        const elapsed = Math.min(duration, Math.max(0, time - now));
        for (const animation of animations) animation.currentTime = elapsed;
        ink!.draw(elapsed / duration);
        if (elapsed < duration) {
          frame = requestAnimationFrame(render);
          return;
        }
        restoreTop();
        settle(next);
        if (moveFocus && atTop()) heading!.focus({ preventScroll: true });
      }

      frame = requestAnimationFrame(render);
    }

    function retargetOnResize() {
      if (destination) transition(destination, false, true);
      else hover.reset();
    }

    function releaseWheelTail() {
      window.clearTimeout(wheelTailTimer);
      if (!discardWheelTail) return;
      discardWheelTail = false;
      if (wheelIsBlocking !== needsBlockingWheel()) updateWheelListener();
    }

    function scheduleWheelTailRelease() {
      window.clearTimeout(wheelTailTimer);
      const remaining = wheelTailIdle - (performance.now() - lastDiscardedWheelAt);
      if (remaining <= 0) releaseWheelTail();
      else wheelTailTimer = window.setTimeout(releaseWheelTail, remaining);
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
          lastDiscardedWheelAt = performance.now();
        }
        if (phase === "opening" && direction > 0 && delta >= 2) {
          restoreTop();
          transition("profile");
        } else if (isAnimating() && startsGesture && delta >= 6) {
          transition(direction > 0 ? "profile" : "opening");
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
            window.scrollBy({ top: event.deltaY * unit, behavior: "smooth" });
            return;
          }
        } else if (direction > 0) {
          // The page is unlocked. Discard only packets from the interrupted swipe.
          event.preventDefault();
          lastDiscardedWheelAt = performance.now();
          scheduleWheelTailRelease();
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
      if (!touch || event.touches.length !== 1) return;
      const point = event.touches[0];
      const vertical = touch.y - point.clientY;
      if (Math.abs(vertical) <= Math.abs(touch.x - point.clientX)) return;
      if (Math.abs(vertical) < gestureThreshold || !touch.startedAtTop) return;
      const next = vertical > 0 ? "profile" : "opening";
      if (isAnimating() || (phase === "opening" && next === "profile") ||
          (phase === "profile" && next === "opening" && atTop() && !touch.handled)) {
        touch.handled = true;
        touch.y = point.clientY;
        transition(next);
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
        if (!event.repeat) transition(down ? "profile" : "opening", down);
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
    window.addEventListener("resize", retargetOnResize);
    preference.addEventListener("change", checkPreference);
    link.addEventListener("click", activateCue);

    return () => {
      mounted = false;
      hover.dispose();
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
      window.removeEventListener("resize", retargetOnResize);
      preference.removeEventListener("change", checkPreference);
      link.removeEventListener("click", activateCue);
    };
  }, []);

  return (
    <header className={styles.hero} id="intro" data-phase="initial" ref={hero}>
      <div className={styles.opening} ref={opening}>
        <HeroDither title={typingTitle} period={typedPeriod} cue={cue} />
        <span className={styles.typedTitle} aria-hidden="true" ref={typingTitle} style={{ "--letter-count": name.length } as CSSProperties}>
          {Array.from(name).map((letter, index) => (
            <span className={styles.typedLetter} key={index} style={{ "--letter-index": index } as CSSProperties}>
              {letter}
            </span>
          ))}
          <span className={`${styles.typedLetter} ${styles.period}`} ref={typedPeriod} style={{ "--letter-index": name.length } as CSSProperties}>
            .
          </span>
          <span className={styles.baseline} ref={landingBaseline} />
          <span className={styles.caret} ref={typingCaret} />
        </span>
        <a className={styles.cue} href="#profile" ref={cue}>
          Scroll to explore
          <span className={styles.chevron} aria-hidden="true" />
        </a>
      </div>
      <canvas className={styles.transport} ref={transportCanvas} aria-hidden="true" />
      <div className="intro" id="profile">
        <div>
          <h1 tabIndex={-1} ref={title}>
            <span className={styles.titleText} ref={profileText}>{name}<span className={styles.baseline} ref={profileBaseline} /></span>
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
