"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import {
  SPRING_MOMENTUM,
  VelocityTracker,
  nearestSnap,
  project,
  rubberbandClamp,
} from "@/lib/motion";

interface Props {
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  label: string;
  hint?: string;
}

const THUMB = 28;

/**
 * Tempo window slider with direct manipulation.
 *
 * The rules this implements, all from the same idea — the control should feel
 * like a physical object rather than a widget:
 *
 *  - The thumb stays glued to the finger, respecting where it was grabbed
 *    rather than snapping its centre under the pointer.
 *  - Feedback is continuous *during* the drag: `onChange` fires the whole way,
 *    not only on release.
 *  - Past the ends it rubber-bands instead of stopping dead.
 *  - On release the resting point is projected from the flick's velocity, then
 *    the spring is handed that same velocity so there's no seam between
 *    dragging and animating.
 */
export function TempoSlider({ value, min = 1, max = 12, onChange, label, hint }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);
  const x = useMotionValue(0);
  const tracker = useRef(new VelocityTracker());
  const grabOffset = useRef(0);
  const reduced = useReducedMotion();

  const usable = Math.max(width - THUMB, 1);
  const steps = Array.from({ length: max - min + 1 }, (_, i) => (i / (max - min)) * usable);

  /* Keep the thumb sized to the track. */
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  /* Follow external value changes, but never fight the finger. */
  useEffect(() => {
    if (dragging || usable <= 1) return;
    const target = ((value - min) / (max - min)) * usable;
    const controls = animate(x, target, reduced ? { duration: 0.15 } : SPRING_MOMENTUM);
    return () => controls.stop();
  }, [value, min, max, usable, dragging, x, reduced]);

  const valueFromX = useCallback(
    (px: number) => {
      const ratio = usable <= 1 ? 0 : px / usable;
      return Math.round(min + ratio * (max - min));
    },
    [min, max, usable],
  );

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track) return;

    (e.target as Element).setPointerCapture?.(e.pointerId);
    const rect = track.getBoundingClientRect();
    const thumbX = x.get();
    const pointerX = e.clientX - rect.left;

    // Respect where the thumb was grabbed. Tapping the bare track instead
    // centres the thumb under the finger, which is what a tap implies.
    const onThumb = pointerX >= thumbX && pointerX <= thumbX + THUMB;
    grabOffset.current = onThumb ? pointerX - thumbX : THUMB / 2;

    tracker.current.reset();
    setDragging(true);

    const next = rubberbandClamp(pointerX - grabOffset.current, 0, usable, usable);
    x.set(next);
    tracker.current.add(next);
    const v = valueFromX(next);
    if (v !== value) onChange(v);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const track = trackRef.current;
    if (!track) return;

    const rect = track.getBoundingClientRect();
    const raw = e.clientX - rect.left - grabOffset.current;
    const next = rubberbandClamp(raw, 0, usable, usable);

    x.set(next); // 1:1 with the finger — no spring in the drag path
    tracker.current.add(next);

    const v = valueFromX(next);
    if (v !== value) onChange(v); // continuous feedback, not just on release
  };

  const endDrag = () => {
    if (!dragging) return;
    setDragging(false);

    const velocity = tracker.current.velocity();
    const projected = x.get() + (reduced ? 0 : project(velocity, 0.99));
    const target = nearestSnap(Math.max(0, Math.min(usable, projected)), steps);

    onChange(valueFromX(target));
    animate(
      x,
      target,
      reduced ? { duration: 0.15 } : { ...SPRING_MOMENTUM, velocity },
    );
  };

  const fillWidth = useMotionValue(0);
  useEffect(() => x.on("change", (v) => fillWidth.set(v + THUMB / 2)), [x, fillWidth]);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="t-micro">{label}</span>
        <span className="t-caption tnum" style={{ color: "var(--text)" }}>
          ±{value}%
        </span>
      </div>

      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="relative mt-2 h-7 cursor-grab touch-none select-none active:cursor-grabbing"
        role="slider"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") onChange(Math.max(min, value - 1));
          if (e.key === "ArrowRight") onChange(Math.min(max, value + 1));
        }}
      >
        {/* rail */}
        <div
          className="absolute top-1/2 h-1.5 w-full -translate-y-1/2 rounded-full"
          style={{ background: "var(--surface-sunken)" }}
        />
        {/* fill */}
        <motion.div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{ width: fillWidth, background: "var(--accent)" }}
        />
        {/* thumb */}
        <motion.div
          className="absolute top-1/2 rounded-full"
          style={{
            x,
            width: THUMB,
            height: THUMB,
            marginTop: -THUMB / 2,
            background: "var(--thumb)",
            boxShadow: "0 1px 3px rgba(0,0,0,.3), 0 3px 10px rgba(0,0,0,.2)",
          }}
          animate={reduced ? undefined : { scale: dragging ? 1.12 : 1 }}
          transition={SPRING_MOMENTUM}
        />
      </div>

      {hint && <p className="t-caption mt-1.5">{hint}</p>}
    </div>
  );
}
