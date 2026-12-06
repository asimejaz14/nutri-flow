"use client";
import {
  Acorn, Bread, BowlFood, BowlSteam, Carrot, Cheese, Coffee, Cookie, CookingPot, Cow, Drop, Egg, Fish, ForkKnife, Grains,
  Hamburger, OrangeSlice, Package, Pepper, type Icon,
} from "@phosphor-icons/react";
import { cn } from "@/components/ui/cn";

/** Each food category gets a consistent icon and pastel hue — our stand-in for food photography. */
const MAP: { match: RegExp; icon: Icon; hue: number }[] = [
  { match: /meat|poultry/i, icon: Cow, hue: 25 },
  { match: /fish|seafood/i, icon: Fish, hue: 220 },
  { match: /egg/i, icon: Egg, hue: 85 },
  { match: /dairy/i, icon: Cheese, hue: 95 },
  { match: /daal|legume/i, icon: BowlSteam, hue: 60 },
  { match: /rice|grain/i, icon: Grains, hue: 75 },
  { match: /bread/i, icon: Bread, hue: 55 },
  { match: /pasta|noodle|cereal/i, icon: BowlFood, hue: 65 },
  { match: /flour/i, icon: Package, hue: 70 },
  { match: /vegetable/i, icon: Carrot, hue: 135 },
  { match: /fruit/i, icon: OrangeSlice, hue: 45 },
  { match: /nut|seed/i, icon: Acorn, hue: 50 },
  { match: /oil|fat/i, icon: Drop, hue: 95 },
  { match: /spice|sweetener|condiment/i, icon: Pepper, hue: 20 },
  { match: /pakistani|south asian|desi/i, icon: CookingPot, hue: 35 },
  { match: /fast food|street/i, icon: Hamburger, hue: 30 },
  { match: /sweet|snack/i, icon: Cookie, hue: 340 },
  { match: /beverage|drink/i, icon: Coffee, hue: 200 },
  { match: /packaged/i, icon: Package, hue: 260 },
];

export function foodVisual(category?: string | null, kind?: "food" | "recipe" | "meal") {
  if (kind === "recipe") return { icon: CookingPot, hue: 35 };
  if (kind === "meal") return { icon: ForkKnife, hue: 160 };
  const m = category ? MAP.find((x) => x.match.test(category)) : null;
  return m ?? { icon: ForkKnife, hue: 160 };
}

export function FoodIcon({ category, kind, size = 40, className }: { category?: string | null; kind?: "food" | "recipe" | "meal"; size?: number; className?: string }) {
  const v = foodVisual(category, kind);
  const I = v.icon;
  return (
    <span aria-hidden className={cn("shrink-0 grid place-items-center rounded-full", className)}
      style={{ width: size, height: size, background: `color-mix(in oklch, oklch(0.8 0.11 ${v.hue}) 26%, var(--surface))`, color: `oklch(0.56 0.12 ${v.hue})` }}>
      <I size={Math.round(size * 0.48)} weight="duotone" />
    </span>
  );
}
