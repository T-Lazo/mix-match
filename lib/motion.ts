/**
 * Motion constants and gesture physics.
 *
 * Apple describes springs with two designer-facing parameters rather than the
 * mass/stiffness/damping triplet:
 *
 *   damping ratio -> overshoot   (1.0 = critically damped, no bounce)
 *   response      -> how quickly the value reaches the target, in seconds
 *
 * Motion's `bounce` + `visualDuration` map onto those directly: `bounce: 0` is
 * critically damped, and `visualDuration` is the time to visually arrive at the
 * target — which is what "response" means. Neither is a fixed duration.
 */

import type { Transition } from "motion/react";

/** Default for anything that isn't momentum-driven. Graceful, no overshoot. */
export const SPRING_UI: Transition = {
  type: "spring",
  bounce: 0,
  visualDuration: 0.35,
};

/** Snappier variant for small, frequent changes. */
export const SPRING_QUICK: Transition = {
  type: "spring",
  bounce: 0,
  visualDuration: 0.25,
};

/**
 * Only for motion the user's own gesture set going — a flick, drag release or
 * throw. Overshoot on something that merely faded in feels wrong.
 */
export const SPRING_MOMENTUM: Transition = {
  type: "spring",
  bounce: 0.2,
  visualDuration: 0.4,
};

/** Sheets and drawers: Apple ships damping ~0.8 / response 0.3 here. */
export const SPRING_SHEET: Transition = {
  type: "spring",
  bounce: 0.2,
  visualDuration: 0.3,
};

/** Reduced-motion equivalent: a short cross-fade, no travel, no overshoot. */
export const FADE_ONLY: Transition = { duration: 0.2, ease: "easeOut" };

/**
 * Project where a flick would come to rest, the way scroll deceleration does.
 *
 * This is Apple's exponential-decay form from the *Designing Fluid Interfaces*
 * sample code — deliberately not the textbook v²/(2a), which decelerates
 * differently and feels wrong.
 *
 * @param velocity px/s at release
 * @param decelerationRate 0.998 ≈ normal scroll feel, 0.99 snappier
 */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Progressive resistance past a boundary. A hard stop reads as "frozen"; this
 * reads as "responsive, but there's nothing more here".
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (
    (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
  );
}

/** Clamp with rubber-banding applied outside the range. */
export function rubberbandClamp(
  value: number,
  min: number,
  max: number,
  dimension: number,
): number {
  if (value < min) return min - rubberband(min - value, dimension);
  if (value > max) return max + rubberband(value - max, dimension);
  return value;
}

/** Pick the snap point nearest a projected resting position. */
export function nearestSnap(projected: number, snaps: number[]): number {
  return snaps.reduce((best, s) =>
    Math.abs(s - projected) < Math.abs(best - projected) ? s : best,
  );
}

/**
 * Rolling pointer history for velocity at release. Using only the last two
 * events makes velocity jittery; a short window smooths it without lag.
 */
export class VelocityTracker {
  private samples: Array<{ v: number; t: number }> = [];

  add(value: number, time = performance.now()) {
    this.samples.push({ v: value, t: time });
    // ~100ms window is enough to be stable and still feel immediate.
    const cutoff = time - 100;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }

  /** px/s. Zero when there isn't enough history to be meaningful. */
  velocity(): number {
    if (this.samples.length < 2) return 0;
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0) return 0;
    return (last.v - first.v) / dt;
  }

  reset() {
    this.samples = [];
  }
}
