import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the custom type scale so `text-xs` (size) and `text-muted` (colour) don't cancel out.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["2xs", "xs", "sm", "base", "lg", "xl", "2xl"] }],
      rounded: [{ rounded: ["ctl", "block", "panel"] }],
    },
  },
});

/** Later classes win, so components can be overridden from the call site. */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
