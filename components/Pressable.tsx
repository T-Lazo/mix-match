"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { SPRING_QUICK } from "@/lib/motion";

type Props = ComponentPropsWithoutRef<typeof motion.button> & {
  children: ReactNode;
  /** How far it depresses. Smaller surfaces can take a deeper press. */
  scale?: number;
};

/**
 * A button that responds on pointer-*down*, not on release.
 *
 * Waiting for `click` to show feedback is the single most common way an
 * interface starts feeling dead. Motion's `whileTap` fires on pointer-down and
 * cancels correctly if the finger slides away before release, which is the
 * behaviour we want.
 */
export function Pressable({ children, scale = 0.97, className = "", ...rest }: Props) {
  const reduced = useReducedMotion();

  return (
    <motion.button
      type="button"
      whileTap={reduced ? undefined : { scale }}
      transition={SPRING_QUICK}
      className={`pressable focus-ring ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
