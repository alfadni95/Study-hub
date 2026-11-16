# Study Hub — Phase 1 (Core) design

The full product spec is `SPEC.md` at the repo root; it is the source of truth. This note records
only the approach and the builder's calls for Phase 1.

## Intent
One private place where a master's cohort (10–60 students, mostly on phones) finds every lecture
ready to study and sees what is due. Phase 1 delivers the core: auth, invites, roles, courses,
lectures, DOCUMENT (PDF + PowerPoint conversion), AUDIO, LINK, assignments with deadlines, Home /
Course / Lecture / Assignments pages, Arabic/English, Dockerfile, README.

Done when: a fresh deploy seeds an admin, a student joins by invite, and on a phone-sized screen
sees a lecture's slides and audio and the deadline countdown.

## Approaches
1. **One Next.js app, server actions + route handlers, SQLite/Prisma, files on disk (chosen).**
   Matches SPEC §3 exactly; one container, nothing to maintain.
2. Separate API server + SPA — more moving parts, contradicts "keep it this simple".
3. Off-the-shelf LMS (Moodle etc.) — the "heavy LMS" anti-goal.

## Builder's calls (SPEC §13)
- Auth: hand-written DB sessions (random token, SHA-256 hashed in DB, httpOnly cookie) with
  argon2 (`@node-rs/argon2`). No auth library.
- CSRF: SameSite=Lax cookie + Origin check on mutating requests (server actions already check Origin).
- Rate limiting: in-memory, per IP + key (single container).
- i18n: next-intl without URL prefixes; locale from user record / cookie; default Arabic.
- PDF viewing: `react-pdf` (pdf.js), one page at a time with pinch-friendly fit-to-width.
- Job runner: in-process queue backed by a `Job` table, one job at a time, resumed on start.
- Files: random names under `/data/uploads`, served only by `/api/files/[id]` with Range support.
- Font: IBM Plex Sans Arabic, self-hosted via `@fontsource`.
- Tests: vitest for permissions, file access without login, deadline status in Asia/Riyadh.
- Deployment: Coolify builds the Dockerfile from this GitHub repo; volume at `/data`.

## Out of scope for this phase
Video, notes, resume position, study packs, admin API/CLI/skills, discussion, search, PWA — Phases 2–4.
