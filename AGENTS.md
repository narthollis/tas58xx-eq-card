# AGENTS.md

Guidance for AI coding agents and contributors working on `tas58xx-eq-card`.

## General

- Always verify TypeScript compilation, tests, and bundling locally (`npm run typecheck && npm test && npm run build`).
- Be explicit in commits, PRs, and summaries about what was actually verified vs. what requires manual testing in Home Assistant.

## Architecture

A Home Assistant Lovelace custom card built with **Lit 3**, **TypeScript**, and **Rollup** for TI TAS5805M / TAS5825M DSP amplifiers running ESPHome's `tas58xx` component.

- `src/tas58xx-eq-card.ts` — Main `<tas58xx-eq-card>` element: entity discovery (`device_prefix`, `left_prefix` / `right_prefix`, or explicit `bands`), bi-amp `L` / `R` / `Link` switching, SVG frequency response curve (`biquad` 48 kHz peaking filter sum or `spline`), pointer node dragging, range faders, presets, and hardware bypass toggle.
- `src/tas58xx-eq-card-editor.ts` — Visual Lovelace `<tas58xx-eq-card-editor>` element.
- `src/eq-math.ts` — Pure DSP math, gain bounds/snapping, and SVG curve path builders.
- `src/eq-discovery.ts` — Pure entity prefix extraction and frequency-suffix discovery helpers.
- `src/types.ts` — Shared config and band/preset TypeScript interfaces.
- `test/` — Vitest + `happy-dom` unit and component tests.
- `rollup.config.mjs` — Bundles `src/tas58xx-eq-card.ts` into `dist/tas58xx-eq-card.js` (ES module, minified).
- `hacs.json` — HACS Dashboard plugin manifest (`tas58xx-eq-card.js`).
- `.github/workflows/ci.yml` — Runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` on PRs and pushes to `main`.
- `.github/workflows/release.yml` — Runs checks/tests, builds, and attaches `dist/tas58xx-eq-card.js` when a GitHub Release is published.

## Commands

```bash
npm ci              # Install locked dependencies
npm run typecheck   # Run tsc --noEmit
npm test            # Run Vitest unit & component tests
npm run build       # Build dist/tas58xx-eq-card.js
npm run watch       # Rebuild on file changes
```

## Working Rules & Gotchas

- **Do not commit build artifacts:** `dist/` and `node_modules/` are gitignored; release artifacts are produced by CI.
- **Verification gate:** Run `npm run typecheck && npm test && npm run build` before committing or opening a PR.
- **Home Assistant card & editor contracts:**
  - Keep `Tas58xxEqCard.setConfig` resilient during live Visual Editor edits so intermediate states don't break the card preview unnecessarily.
  - Keep `customElements` tag names (`tas58xx-eq-card`, `tas58xx-eq-card-editor`) and `window.customCards` registration intact.
  - Avoid spamming Home Assistant / ESPHome with redundant `number.set_value` service calls when band values are already at target.
- **Repo hygiene:**
  - Do not commit personal full names or email addresses into tracked documentation or license files (`narthollis` is the repo handle).
  - Use feature branches and PRs targeting `main`.
