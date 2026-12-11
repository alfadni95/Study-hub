# Infographic and mind map in the study pack — design

Approved by the admin on 2026-12-11 ("نعم، ابدأ").

## Intent

Two new AI-made parts of a lecture's study pack, next to the interactive board:

- **إنفوجرافيك / Infographic** — one image that sums up the lecture at a glance. Students look at it,
  zoom it, download it and share it (WhatsApp, printing).
- **خرائط ذهنية / Mind maps** — an interactive HTML mind map of the lecture: a central topic with
  branches that open and close by tapping, which can be dragged and zoomed.

## Decided by the admin

- The infographic is an **image**; the mind map is **interactive HTML**.
- Infographic: Claude designs it as an HTML page and renders it to a PNG when generating the pack.
  Staff can also upload their own image (Canva etc.) instead. AI image generators are not used
  (they garble text and formulas and cost credits).
- Mind map: a free HTML page shown in the same sandboxed frame as the board (not a fixed tree
  component).

## Design

**Storage.** `StudyPack.mindmapHtml` (text) and `StudyPack.infographicFileId` (a stored file; set to
null if the file goes). Neither counts towards a complete pack: a lecture stays READY with or without
them, so existing lectures are not sent back to "waiting".

**Rules** (`src/lib/pack.ts`). The pack part `mindmap` follows the board's rules exactly: a complete
HTML document, under 1.5 MB, no localStorage/sessionStorage/cookies. The infographic is a PNG, JPEG or
WebP (checked from its bytes), at most 8 MB, one file.

**Service** (`src/lib/services/packs.ts`). Uploads, partial updates, paste, delete and the raw pack
handle `mindmap` like `board`. New: set the infographic (the previous image file is deleted) and
remove it. The view gains `hasMindmap` and `infographic` (file id, size). The raw pack shows the
mind map's HTML and the infographic's address (read only).

**Access.** `/api/packs/<lectureId>/mindmap` is served like the board (login, hidden lectures refused
to students, `sandbox` CSP, no-store). The infographic is served by `/api/files/<id>`, visible to
whoever may see its lecture (published, or staff of the course).

**Uploading the image.** The admin API takes it at `PUT lectures/:id/infographic` (multipart) and
removes it with `DELETE`; the site's upload route takes `?infographicFor=<lectureId>` from the
lecture's management page, which also has a remove button and the mind-map paste box.

**Lecture page.** After the board: a card «إنفوجرافيك» (AI label; the image across the card; tapping
it opens it full size; «تنزيل الصورة»; report an error) and a card «خرائط ذهنية» (AI label; «افتح
الخريطة» opens the sandboxed frame with full screen; report an error). Shortcuts with ✦, in the
page's order: overview, board, infographic, mind map, quiz, flashcards. English: "Infographic",
"Mind maps".

**Reports.** New report parts `INFOGRAPHIC` and `MINDMAP`.

**Claude's side.** `tools/hub`: a pack folder may hold `mindmap.html` and `infographic.png|jpg|webp`
(the image is uploaded after the other parts); `hub pack part <id> mindmap|infographic <file>`;
`hub pack get -o` saves `mindmap.html`. `tools/render-infographic.mjs <in.html> <out.png>` renders
the page at 1080 px wide (540 CSS px, scale 2), full height. The skills `process-pending`,
`regenerate` and `fix-reports` and the MCP rules describe both parts. The MCP tools can publish the
mind map; the image goes through `tools/hub` only.

**Content rules (in the skills).** Same language rule as the rest of the pack. Infographic: portrait,
readable on a phone without zooming for headings, the lecture's key ideas, formulas and one flow or
comparison; nothing not in the slides. Mind map: central topic, 4–7 main branches from the lecture's
structure, sub-branches with short phrases and formulas; starts with the main branches open; tap to
open/close; drag and pinch/zoom; self-contained like the board.

## Non-goals

Saving them on the device for offline use; making them required for READY; editing the mind map in
the site beyond pasting HTML; AI image generation.

## Rollout

After the admin approves the merge, generate both parts for the existing published lectures (with
the admin's go-ahead, as it changes live content).

## Left to the builder

Exact card markup and copy beyond the names above; the e2e flow; how the manage page lays out the
two new controls.
