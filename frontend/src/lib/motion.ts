// Shared motion vocabulary. Crisp and fast for a daily-use tool; springs only where gestures/interruptions matter.
import type { Transition, Variants } from "motion/react";

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export const t = {
  fast: { duration: 0.18, ease: EASE_OUT } satisfies Transition,
  base: { duration: 0.24, ease: EASE_OUT } satisfies Transition,
  drawer: { duration: 0.42, ease: EASE_DRAWER } satisfies Transition,
  spring: { type: "spring", duration: 0.45, bounce: 0.12 } satisfies Transition,
  layout: { type: "spring", duration: 0.38, bounce: 0 } satisfies Transition,
};

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: t.base },
  exit: { opacity: 0, y: -4, transition: { duration: 0.14, ease: EASE_OUT } },
};

export const stagger = (step = 0.04, delay = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren: step, delayChildren: delay } },
});

export const listItem: Variants = {
  hidden: { opacity: 0, y: 6, filter: "blur(2px)" },
  show: { opacity: 1, y: 0, filter: "blur(0px)", transition: t.base },
  exit: { opacity: 0, scale: 0.98, transition: { duration: 0.15, ease: EASE_OUT } },
};
