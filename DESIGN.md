# Design System: SurgeOps

The operations console for surge detection and inventory routing. This document
is the single source of truth for the interface.

Target feel: **modern, premium SaaS** — the restraint of Linear, Vercel, Stripe
and Notion. Clean and confident rather than flashy or decorated.

---

## 1. Atmosphere

A quiet, spacious console. White surfaces on a soft neutral canvas, hairline
borders, and a single blue that marks everything actionable. Colour appears only
where it carries meaning — severity, state, or an action — so a red badge
genuinely reads as alarming instead of competing with decoration.

- **Density:** 6 — comfortable, not cramped. Operators scan this all day.
- **Variance:** 2 — predictable and symmetric on purpose. This is a monitoring
  tool; consistent positions are what make it fast to read.
- **Motion:** 2 — 150ms colour/opacity transitions and a 1px press on buttons.
  Nothing loops, pulses, or breathes.

---

## 2. Colour

**Neutral base, one accent.** Every interactive affordance is the accent;
nothing decorative is.

| Token | Value | Role |
|---|---|---|
| `--color-accent` | `#0A21C0` | The only interactive colour: primary buttons, active nav, links, focus rings, the live chart series |
| `--color-accent-hover` | `#0B1EA8` | Primary button hover |
| `--color-accent-soft` | `#EEF0FD` | Active nav row, info badge fill |
| `--color-canvas` | `#FAFAFA` | App background |
| `--color-surface` | `#FFFFFF` | Cards, tables, panels, the nav rail |
| `--color-hairline` | `#E8E8ED` | Every border and divider — one weight throughout |

**Text:** `slate-900` primary · `slate-700` body · `slate-600` labels ·
`slate-500` metadata. **`slate-400` is banned for text** — it measures 2.56:1 on
white, below the 4.5:1 AA floor. It survives only on purely decorative icons.

**Semantic states:** `emerald-600` healthy · `amber-500` warning · `rose-600`
critical. Used for status only, never for chrome.

Measured contrast on white: accent 10.54:1, slate-900 17.85:1, slate-600 7.58:1,
slate-500 4.76:1. Accent on `accent-soft` is 9.3:1.

> The former multi-brand palette (coral, cyan) is retired from all chrome. Cyan
> and coral remain defined **only** as chart data-viz tokens.

---

## 3. Typography

**One family: Geist Sans**, with **Geist Mono** for numerals. Geist (Vercel,
SIL OFL, on Google Fonts) was drawn specifically for developer tools and product
dashboards — the same neutral skeleton as Inter with slightly more rounded
terminals and a little more character, at no cost to legibility at 12–13px.
Inter and Space Grotesk are both retired: Inter as the over-used safe default, a
second display face as exactly the decoration this aesthetic avoids. Hierarchy
comes from size, weight and colour. Mono is reserved for numerals (`.num`,
tabular figures) so digits align and don't jitter as values poll.

| Token | Spec | Use |
|---|---|---|
| `.page-title` | 22–26px / 600 / -0.02em | One per view |
| `.section-title` | 15px / 600 / -0.01em | Card headers |
| body | 13–14px / 400–500 | Content |
| `.label` | 12px / 500 / slate-600 | Form and field labels |
| `.label-faint` | 12px / 400 / slate-500 | Metadata |
| `.stat` | 30px / 600 / -0.025em / tabular | KPI values |

Negative tracking on large text is what makes headings feel typeset rather than
default. All-caps micro-labels are gone.

---

## 4. Components

* **Cards** — `.card`: white, 1px hairline, `rounded-xl` (12px), a single soft
  shadow (`0 1px 2px rgba(16,24,40,0.04)`). Depth comes from layering and
  borders, never from heavy elevation.
* **KPI cards** — label + quiet monochrome icon, then the number at 30px, then a
  delta row. The number is the only thing meant to catch the eye; coloured icon
  tiles were removed.
* **Buttons** — `.btn-primary` solid accent; `.btn-ghost` white with a hairline.
  Both `rounded-lg`, 150ms transition, 1px `active:translate-y` press. No glows.
* **Inputs** — hairline border, darkening hover, accent focus ring.
* **Badges** — `rounded-md`, 12px, tinted background with darker ink of the same
  hue. One per row.
* **Nav** — `.rail-item`: 36px rows on a light rail. The active row is an
  `accent-soft` fill plus a 3px left indicator, with accent text and icon —
  unmistakable without a heavy block of colour.
* **Tables** — hairline row rules, no zebra striping, `.label` headers, numeric
  columns right-aligned and monospaced.
* **Charts** — flat fills (solid accent for live, neutral for baseline),
  horizontal gridlines only, legend beneath the plot. No gradients.
* **Loading** — skeletons matching real layout. No spinners except in a button
  while its request is in flight.
* **Empty states** — name the cause and the next action, never bare "No data".

---

## 5. Layout

Measured against published dashboard conventions (Linear/Stripe/Vercel-class):

| Element | Spec | Implemented |
|---|---|---|
| Sidebar width | 256px | 256px |
| Nav row height | 36px, 12px padding, 8px radius | 36px |
| Nav active state | soft accent fill + 3px left indicator | yes |
| Section headers | 12px uppercase, 24px top margin | yes |
| KPI cards above the fold | 4–6 max | 4 |
| KPI primary number | 28–32px | 30px |
| Grid gutters | 24px | 24px |
| Table header | sticky, solid background, z-10 | yes (44px) |
| Table rows | 48–52px comfortable | 48–52px single-line; ~56px where a row carries two lines of real content |
| Viewport baseline | 1366px | verified |

- Light nav rail (256px) + 64px header; content scrolls in the main region.
- Content is capped at **1400px** and centred, with 20–32px gutters and 32px
  between sections.
- CSS Grid for every multi-column region. No `calc()` percentage math.
- **< 768px:** the rail hides and the header's select nav takes over; every grid
  collapses to one column. No horizontal page scroll — wide tables scroll inside
  their own container. Verified at 375px.

---

## 6. Motion

150ms, standard easing, `transform`/`opacity` and colour only. No perpetual
animation: on a monitoring surface a permanently moving element trains the
operator to ignore movement, which is the exact signal a real surge needs.
`prefers-reduced-motion` is honoured globally.

---

## 7. Accessibility

- All text meets WCAG AA (4.5:1); `slate-400` text is banned on that basis.
- Every interactive element has a visible `focus-visible` ring: 2px accent at
  35% with a 2px offset.
- Buttons are ≥ 36px tall; `.btn` defaults to a comfortable 40px+.
- Icon-only controls carry `aria-label`; toggles use `role="switch"` +
  `aria-checked`; active nav uses `aria-current="page"`; decorative marks are
  `aria-hidden`.

---

## 8. Anti-patterns (banned)

- `slate-400` (or lighter) for text
- All-caps micro-labels under 11px; `font-black` on anything but a metric
- A second display typeface; Inter as the default UI face
- More than one accent colour; coloured icon tiles; decorative colour on chrome
- Gradient fills used as decoration; neon or outer-glow shadows
- Mixed corner radii within a screen
- `outline-none` without a replacement focus ring
- Perpetual animation on idle elements
- Dev/debug scaffolding given equal weight to live operational data
- Fabricated telemetry or fake precision
- AI copywriting clichés — "Elevate", "Seamless", "Unleash", "Next-Gen"
