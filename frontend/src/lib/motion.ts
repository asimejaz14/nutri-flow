import type { Transition, Variants } from "motion/react";

/** Shared motion vocabulary: springs for UI, short tweens for micro-interactions. */
export const spring: Transition = { type: "spring", stiffness: 380, damping: 32, mass: 0.8 };
export const springSoft: Transition = { type: "spring", stiffness: 220, damping: 30 };
export const quick: Transition = { duration: 0.18, ease: [0.22, 1, 0.36, 1] };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8, filter: "blur(4px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)", transition: spring },
  exit: { opacity: 0, y: -4, filter: "blur(2px)", transition: quick },
};

export const listItem: Variants = {
  hidden: { opacity: 0, height: 0 },
  show: { opacity: 1, height: "auto", transition: spring },
  exit: { opacity: 0, height: 0, transition: quick },
};

export const stagger = (step = 0.04): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step } },
});
