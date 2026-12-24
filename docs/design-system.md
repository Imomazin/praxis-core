# Design system: PRAXIS COMMAND

PRAXIS now uses an original executive command-centre identity. It replaces the earlier "laboratory notebook" direction (warm paper and a serif display face), which was retired on 2026-12-21. Its parts are:

- deep slate surfaces with a faint signal grid;
- one luminous accent per laboratory;
- condensed monospaced uppercase labels;
- tabular figures;
- a heavy, tight sans-serif display.

It borrows no assets, interfaces or artwork from games, other Ambidexters products (VisTa, Lumina) or third parties. The illustrations, such as the hero enterprise diagram and the capstone schematic, are original SVG drawn from simulation state.

All tokens are in `src/app/globals.css`, with command-centre components in `src/app/command.css`. There are two deliberate themes, not colour inversions:

- **Command (dark), the default.** It is the product identity.
- **Briefing (light).** An opt-in from the header toggle, for projectors and preference. Printing always uses it.

## Tokens

| Group | Command (default) | Briefing (light) | Use |
| --- | --- | --- | --- |
| Surfaces | `--paper #0a1018`, `--paper-raised #111a25`, `--paper-sunk #070b11` | `#eef2f6`, `#f8fafc`, `#e1e7ee` | Page, panels and wells |
| Text | `--ink #e8eef5`, `--ink-2 #b8c4d2`, `--ink-3 #8e9cae` (15.6, 10.1 and 6.3:1 on raised) | `#0f1722`, `#364253`, `#556173` | Body, secondary and tertiary text |
| Lab accents | capstone `#4cc9d6`, core `#5db3a0`, pi `#e0825f` | `#0b6670`, `#1e5e52`, `#a2402a` | `--lab` per laboratory; `--on-lab` is the text colour on a lab-coloured button |
| Status | `--good`, `--warn`, `--crit`, each with a `-wash` | Same roles | Always paired with an icon and a word |
| Chart series | `#6f8fe8`, `#e0703f`, `#1fa587`, `#b386e0` on `#101822` | `#2f55b5`, `#c8502a`, `#00866c`, `#8e4fb8` on `#f8fafc` | Both sets pass the six-check palette validator (2026-12-21) |
| Type | Inter Tight (display at weights 560–650 and interface), IBM Plex Mono (figures, labels, wordmark) | Same | Self-hosted. Fraunces was removed |

## Verification
`tests/e2e/theme-check.mjs` loads 15 public and demonstration pages in both themes at 390, 768, 1024, 1440 and 1920 px. It checks for horizontal overflow at every width and runs axe (WCAG 2.2 A/AA) at 390 and 1440 px. Screenshots and the report are in `docs/evidence/themes/`.

## Chart rules

- Every chart has a "Show values as a table" toggle and a hover layer.
- One y-axis only; there are no dual-axis charts.
- Text uses text colours, never series colours.
- Charts measure their container, so type stays at its designed size at any width.
- Ranges show the 10th–90th percentile as a thin line and the middle half as a band, and say that they are not forecasts.

## Accessibility

The target is WCAG 2.2 AA. The following are in place:

- Every journey page passes automated axe scans.
- Pages have landmarks, a skip link, and labelled form controls with hints.
- Tabs use the ARIA tabs pattern.
- Live regions announce period results.
- Motion is disabled under `prefers-reduced-motion`, and lab videos then never load.
- Focus outlines are visible, and forced-colours mode is supported.

Manual screen-reader testing is still outstanding.

## Responsive behaviour

- Up to 720 px, the navigation moves to its own scrollable row.
- In the 721–1023 px band the header also wraps; from 1024 px it is a single row.
- The workspace decision rail stacks below the main column on narrow screens.
- No page scrolls horizontally at 390 px. The browser journeys check this.
