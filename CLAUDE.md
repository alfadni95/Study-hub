# Study Hub — notes for Claude Code

- Product spec: `SPEC.md`. Build phase by phase and stop for review after each phase.
- Read `AGENTS.md` first: this Next.js version differs from older ones (e.g. `src/proxy.ts`, not middleware).
- Rules live in `src/lib/services/*` and take an explicit `actor`; server actions in `src/lib/actions/*` stay thin.
- Every user-facing text goes in both `src/i18n/ar.json` and `src/i18n/en.json` (a test checks the keys match).
- Use logical CSS classes (`ms-`, `pe-`, `start-`…) so Arabic (RTL) and English (LTR) both work.
- Dates: always through `src/lib/dates.ts` (Asia/Riyadh, Latin digits).
- Before saying something works: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, and for UI
  changes `node tests/e2e/phase1.mjs` and `node tests/e2e/phase2.mjs`, each against a fresh database
  (after `next build`, or after deleting `.next` if the dev server keeps reloading pages).
