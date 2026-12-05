# NutriLoop — Design direction

## Subject, audience, job
A personal nutrition ledger used several times a day, mostly on a phone, by someone
who trains and eats a largely South Asian diet. The primary job: **log quickly, see
what's left today, and adapt the rest of the day's plan**.

## Concept: the day is a budget, not a scorecard
The interface treats each day as a running budget. The product's core distinction —
*planned* vs *eaten* — becomes its visual signature:

**The budget bar.** Every nutrient is a single horizontal track with three states:
- **solid** — eaten (from the journal)
- **hatched** — still planned (remaining planned meals)
- **empty track** — headroom left to the target tick

When food is logged, the solid segment grows and the hatched segment shrinks with a
spring, so the user *sees* what changed. Going past the target extends the solid
segment beyond the tick in the "over" colour — no alarms, no red screens.

Everything else stays quiet so that bar can carry the page.

## Tokens (defaults — all configurable in Settings → Appearance)

| Role | Light | Dark | Note |
|---|---|---|---|
| Paper (page) | `#F4F5F2` | `#121513` | faint green-grey, not cream |
| Surface | `#FFFFFF` | `#1A1E1B` | |
| Ink | `#1A1F1C` | `#E7EBE7` | |
| Muted ink | `#636D67` | `#9AA49E` | |
| Line | `#E1E4DF` | `#2A302C` | hairlines over shadows |
| Accent (Herb) | `#1F7A55` | `#4FB386` | user-configurable |

Nutrient colours are semantic and fixed (they encode data, not brand), drawn from the
kitchen: protein **indigo** `#3E5BD8`, carbs **turmeric** `#D4961C`, fat
**pomegranate** `#C24E6A`, fiber **olive** `#788A2C`. Over-target uses **chilli**
`#B5462A`.

**Type.** One family, Manrope by default (configurable: Inter, Geist, IBM Plex
Sans). Scale 12 / 13 / 15 / 17 / 21 / 28 / 40, tabular figures everywhere numbers
appear, sentence case throughout. No all-caps eyebrow labels, no monospace data labels.

**Shape.** Radius encodes hierarchy: 16px sheets/panels, 12px meal blocks, 10px
controls, full-round only for the day-type toggle and avatars. Elevation: hairline
borders by default; a single soft shadow is reserved for things that float (sheets,
popovers, the mobile log button).

**Motion.** `motion/react`, springs (stiffness ~380, damping ~32) for UI; 160–220 ms
for micro-interactions. One orchestrated moment: budget bars filling on load. Every
other animation answers a user action (sheet opens, item inserted/removed, tab
indicator). `prefers-reduced-motion` disables transforms globally.

## Layout
```
Desktop                                      Mobile
┌────┬──────────────────────────┬─────────┐  ┌───────────────────┐
│rail│ Day header (date, type)  │ Budget  │  │ Day header        │
│    │ Timeline of meals and    │ panel   │  │ Budget (compact)  │
│    │ journal entries          │(sticky) │  │ Timeline          │
│    │                          │ Adjust  │  │                   │
└────┴──────────────────────────┴─────────┘  ├───────────────────┤
                                             │ tabs  [ + Log ]   │
                                             └───────────────────┘
```
Content is left-aligned on a 12-column grid; the timeline uses a vertical time
spine so meals, completed entries and unplanned snacks read chronologically.

## Review against generic defaults (what changed and why)
- First instinct was macro **rings** — the fitness-app cliché, and rings can't show
  planned vs eaten. Replaced with the three-state budget bar.
- First palette had a cream background and terracotta accent — a known generated-UI
  tell. Replaced with a cooler paper and a herb green taken from the subject.
- Avoided "everything in identical cards": the timeline uses a spine and hairlines;
  only interactive meal blocks get a surface.
