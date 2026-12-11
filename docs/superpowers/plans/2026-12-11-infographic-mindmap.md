# Infographic and Mind Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two new study-pack parts per lecture: an infographic image and an interactive HTML mind map, shown on the lecture page like the board.

**Architecture:** `mindmap` is a new pack part with the board's rules, stored in `StudyPack.mindmapHtml` and served sandboxed at `/api/packs/<id>/mindmap`. The infographic is a stored image file referenced by `StudyPack.infographicFileId`, uploaded through the existing multipart handler with a new target and served by `/api/files/<id>`. Neither part counts towards READY.

**Tech Stack:** Next.js 16 (read AGENTS.md), Prisma 7 + SQLite, next-intl, vitest, Playwright e2e scripts.

**Spec:** `docs/superpowers/specs/2026-12-11-infographic-mindmap-design.md`

## Global Constraints

- Rules in `src/lib/services/*` with an explicit actor; actions stay thin.
- Every text in both `src/i18n/ar.json` and `src/i18n/en.json`; logical CSS classes.
- Names: `pack.infographic` = «إنفوجرافيك» / "Infographic"; `pack.mindmap` = «خرائط ذهنية» / "Mind maps"; section ids `infographic`, `mindmap`.
- Mind map: same checks as the board (complete HTML, < 1.5 MB, no localStorage/sessionStorage/cookies); served with `Content-Security-Policy: sandbox allow-scripts allow-popups`, `Cache-Control: private, no-store`.
- Infographic: PNG/JPEG/WebP by content, ≤ 8 MB, exactly one file; replacing deletes the old file.
- READY still means the five original parts.
- Before saying it works: `npm test`, `npx tsc --noEmit`, `npx eslint src tests`, e2e `phase1`, `phase2`, `phase3`, `visuals` on fresh databases after `next build`.
- Merging to `main` deploys live: only with the admin's go-ahead.

## Review Focus

- A PDF or an 8.1 MB image sent as the infographic: refused (415 / 413), the old image stays.
- Replacing the infographic: the old file row and disk file are gone; students see the new one.
- A hidden (draft) lecture's infographic file and mind map: 404 for students, fine for staff.
- A lecture whose pack has only the infographic or only the mind map: page shows just that card; READY status unchanged.
- Deleting the lecture removes the infographic file from disk (no orphan).

---

### Task 1: Storage, rules and service

**Files:**
- Modify: `prisma/schema.prisma` (+ migration `infographic_mindmap`), `src/lib/pack.ts`, `src/lib/services/packs.ts`, `src/lib/services/content.ts` (lecture delete also deletes the infographic file)
- Test: `tests/pack-visuals.test.ts`

**Interfaces:**
- Produces: `Pack.mindmap?: string`; `PACK_PARTS` includes `"mindmap"` (not required for a full PUT); `PASTE_PARTS = ["board","mindmap","quiz","flashcards"]`; `PackView.hasMindmap: boolean`, `PackView.infographic: { fileId: string; size: number } | null`; `getMindmapHtml(user, lectureId): Promise<string>`; `setInfographic(actor, lectureId, fileId: string): Promise<void>` (file already stored; deletes the previous one); `deleteInfographic(actor, lectureId): Promise<void>`; `getPackRaw` adds `mindmap` and `infographic: string | undefined` (`/api/files/<id>`); `REPORT_PARTS` adds `"INFOGRAPHIC","MINDMAP"`; `INFOGRAPHIC_MAX_BYTES = 8 * 1024 * 1024`.

- [ ] Step 1: failing tests — mind map stored via partial put, shown as `hasMindmap`, refused like a board (not HTML / localStorage); a lecture with five parts stays READY when mindmap added or infographic removed, and a lecture with only the mindmap is not READY; paste/delete/pastedParts handle mindmap; `setInfographic` replaces and deletes the old StoredFile; `deleteInfographic`; hidden lecture → `getMindmapHtml` NotFound for students; reports accept `MINDMAP`; deleting a lecture deletes its infographic file.
- [ ] Step 2: run `npx vitest run tests/pack-visuals.test.ts` → FAIL.
- [ ] Step 3: implement; `npx prisma migrate dev --name infographic_mindmap`.
- [ ] Step 4: tests pass; `npx tsc --noEmit` clean.
- [ ] Step 5: commit `Infographic and mind map: storage, rules and service`.

### Task 2: Access, uploads, admin API, hub

**Files:**
- Create: `src/app/api/packs/[lectureId]/mindmap/route.ts`, `tools/render-infographic.mjs`
- Modify: `src/app/api/files/[id]/route.ts` (visible via a pack's infographic), `src/lib/services/attach.ts` (target `{ infographicFor: lectureId }`, image only, exactly one file, ≤ 8 MB, calls `setInfographic`), `src/app/api/upload/route.ts` (doc line), `src/lib/adminApi.ts` (`PUT|DELETE lectures/:id/infographic`), `tools/hub` (folder files `mindmap.html`, `infographic.png|jpg|jpeg|webp`; `pack part … mindmap|infographic`; `pack get -o` writes `mindmap.html`), `src/lib/mcp.ts` + `src/lib/mcpRules.ts` (mention mindmap; image via hub)
- Test: `tests/pack-visuals.test.ts` (routes), `tests/admin-api.test.ts`

- [ ] Step 1: failing tests — mindmap route: 401 without login, sandbox CSP for a student, 404 for a hidden lecture; files route serves the infographic to a student of a published lecture and 404 for a hidden one; upload target refuses a PDF (415), two images (400), > 8 MB (413) and keeps the old image; admin API PUT stores and DELETE removes.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: pass, tsc clean.
- [ ] Step 5: commit `Infographic and mind map: access, uploads, admin API and hub`.

### Task 3: Lecture page and management page

**Files:**
- Modify: `src/components/pack/BoardFrame.tsx` (prop `part: "board" | "mindmap"`, default board), `src/components/pack/ReportButton.tsx` (parts), `src/app/(app)/lectures/[id]/page.tsx` (cards + shortcuts), `src/app/(app)/manage/lectures/[id]/page.tsx` (mind-map paste box; infographic upload + preview + remove), `src/lib/actions/pack.ts` (`removeInfographic`), admin reports page part labels, i18n
- Test: `tests/e2e/visuals.mjs`

- [ ] Step 1: failing e2e (fresh DB, phone, Arabic): admin creates course+lecture with slides.pdf, pastes a mind map on the manage page, uploads a PNG infographic (generated by the script with Playwright screenshot), replaces it with a second PNG; student: shortcuts `#infographic` and `#mindmap` (✦), infographic `img` loads (naturalWidth > 0) with download link `?download=1`, «افتح الخريطة» opens a sandboxed iframe whose content renders the map's text; reports a MINDMAP error; admin removes the infographic → student no longer sees the card.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: pass; `npm test`, tsc, eslint.
- [ ] Step 5: commit `Infographic and mind map: lecture page and management`.

### Task 4: Skills, docs, verify

**Files:** `.claude/skills/process-pending/SKILL.md`, `.claude/skills/regenerate/SKILL.md`, `.claude/skills/fix-reports/SKILL.md`, `README.md`, `PROGRESS.md`

- [ ] Step 1: write the content rules (spec) and the commands (render, upload) into the skills; README parts list + e2e row; PROGRESS line.
- [ ] Step 2: render a sample infographic with `tools/render-infographic.mjs` and check the PNG is 1080 px wide.
- [ ] Step 3: `next build`; fresh DBs: `phase1`, `phase2`, `phase3`, `visuals`; `npm test`, tsc, eslint.
- [ ] Step 4: self-review against Review Focus; commit `Infographic and mind map: skills and docs`; ask the admin before merging.
