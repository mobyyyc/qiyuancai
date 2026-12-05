import type { createInkTransition, InkTitle } from "./ink-transition";

type HoverTarget = {
  ink: NonNullable<ReturnType<typeof createInkTransition>>;
  title: InkTitle;
};

export function setupTitleHover(
  stage: HTMLElement,
  title: HTMLElement,
  period: HTMLElement,
  getTarget: (cover: DOMRect) => HoverTarget | null,
  setVisible: (visible: boolean) => void,
) {
  let target: HoverTarget | null = null;
  let pointer: PointerEvent | null = null;
  let frame = 0;
  let lastTime = 0;
  let x = 0;
  let y = 0;
  let strength = 0;
  let goal = { x: 0, y: 0, strength: 0 };

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTime = 0;
    pointer = null;
    strength = 0;
    goal.strength = 0;
    target?.ink.endHover();
    target = null;
    setVisible(false);
  }

  function draw(time: number) {
    frame = 0;
    if (!target) return;
    const elapsed = lastTime ? Math.min(time - lastTime, 48) : 16;
    lastTime = time;
    const follow = 1 - Math.exp(-elapsed / 78);
    const fade = 1 - Math.exp(-elapsed / (goal.strength > strength ? 105 : 135));
    x += (goal.x - x) * follow;
    y += (goal.y - y) * follow;
    strength += (goal.strength - strength) * fade;
    if (!goal.strength && strength < 0.006) {
      reset();
      return;
    }

    target.ink.drawHover(x, y, strength);
    setVisible(true);
    if (Math.abs(goal.strength - strength) > 0.006 || Math.hypot(goal.x - x, goal.y - y) > 0.2) {
      frame = requestAnimationFrame(draw);
    } else {
      lastTime = 0;
    }
  }

  function leave() {
    pointer = null;
    goal = { x, y, strength: 0 };
    if (target && !frame) frame = requestAnimationFrame(draw);
  }

  function move(event: PointerEvent) {
    if (event.pointerType !== "mouse" || event.buttons) {
      leave();
      return;
    }
    pointer = event;
    const bounds = title.getBoundingClientRect();
    const right = period.getBoundingClientRect().right;
    const { clientX, clientY } = event;
    const distance = Math.hypot(
      Math.max(bounds.left - clientX, clientX - right, 0),
      Math.max(bounds.top - clientY, clientY - bounds.bottom, 0),
    );
    const proximity = Math.max(0, 1 - distance / 22);
    if (!proximity) {
      leave();
      return;
    }

    const cover = stage.getBoundingClientRect();
    goal = { x: clientX - cover.left, y: clientY - cover.top, strength: proximity * proximity * (3 - 2 * proximity) };
    if (!target) {
      target = getTarget(cover);
      if (!target) return;
      target.ink.beginHover(target.title, cover);
      x = goal.x;
      y = goal.y;
    }
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function refresh() {
    if (pointer) move(pointer);
  }

  stage.addEventListener("pointermove", move, { passive: true });
  stage.addEventListener("pointerleave", leave);
  period.addEventListener("animationend", refresh);
  window.addEventListener("blur", leave);

  return {
    refresh,
    reset,
    dispose() {
      reset();
      stage.removeEventListener("pointermove", move);
      stage.removeEventListener("pointerleave", leave);
      period.removeEventListener("animationend", refresh);
      window.removeEventListener("blur", leave);
    },
  };
}
