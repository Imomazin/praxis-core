# Design system

PRAXIS should look like a laboratory notebook and a well-set financial report, not a generic SaaS dashboard. Its identity rests on:

- warm paper surfaces and ink-coloured text;
- a serif display face, with monospaced figures where numbers are compared;
- ruled ledger lists instead of card grids;
- one accent colour per lab.

It borrows no visual assets from other Ambidexters products or from third parties.

All tokens are defined in `src/app/globals.css`. Light and dark themes are each chosen deliberately, not produced by inverting colours. The theme follows the system setting, and the header toggle can override it.

## Tokens

| Group | Light values | Use |
| --- | --- | --- |
| Surfaces | `--paper #f5f1e8`, `--paper-raised #fbf8f2`, `--paper-sunk #ece6d9` | Page, panels and wells |
| Text | `--ink #1c1a16`, `--ink-2 #48433a`, `--ink-3 #6a6458` | Body, secondary and tertiary text. All pass 4.5:1 on every surface |
| Lab accents | `--lab-core #1e5e52`, `--lab-pi #a2402a` | `--lab` is set per lab and used for current-state markers |
| Status | `--good`, `--warn`, `--crit`, each with a `-wash` background | Always paired with an icon and a word (✓ Green, ! Amber, ✕ Red) |
| Chart series | `--s1 #2f55b5`, `--s2 #c8502a`, `--s3 #00866c`, `--s4 #8e4fb8` | Assigned by entity in a fixed order; checked for colour-vision deficiency with the palette validator |
| Type | Fraunces (display), Inter Tight (interface), IBM Plex Mono (figures and labels) | Self-hosted |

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
