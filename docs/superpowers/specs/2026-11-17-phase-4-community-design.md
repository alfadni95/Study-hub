# Study Hub — Phase 4 (Community and polish) design

The full product spec is `SPEC.md`; it is the source of truth. This note records the scope as
agreed with the admin and the builder's calls for Phase 4.

## Intent
Turn the lecture library into a shared place for the cohort and finish the polish needed before
daily use: discuss each lecture, get told what is new, find anything fast, revise a whole course
before an exam, install the site on the phone, and read it comfortably at night.

Done when (builder's proposal, SPEC gives none for Phase 4): on a phone, a student posts a question
with maths and a photo under a lecture, a classmate's reply is marked as the answer, the asker sees
the reply in the bell, `12:34` in the post jumps the video, search finds the post and a word from a
lecture summary, a revision session mixes questions and due cards from two lectures, and the site
installs from the browser and follows the chosen dark theme.

## Scope (agreed 17 Nov)
Discussion, note-to-discussion sharing, notifications, search, revision mode, PWA, dark theme, and
instructor pin/delete in their own courses.

**Dropped by the admin:** `GET /api/integrations/upcoming-assignments` for n8n (SPEC §11 Phase 4).
Not built.

**Agreed calls:**
- Notifications live in the site only (the bell). No phone push, no email (SPEC non-goal).
- Built feature by feature with a commit each; one review stop at the end of the phase.

## Approaches
1. **Extend the current app: new tables + services + server actions, polling for freshness (chosen).**
   Same pattern as Phases 1–3; SPEC §5.4 says no sockets.
2. Server-sent events for live discussion — real-time is not needed and adds long-lived connections.
3. External search (Meilisearch etc.) — a second service; SPEC §3 says SQLite FTS5.

## Builder's calls

### Discussion (SPEC §5.4)
- One `Post` table: lecture, author, `parentId` (null = top-level; replies only under a top-level
  post, so one level), text (≤ 5000 chars), optional image file, `isQuestion`, `acceptedReplyId`,
  `pinned`, optional anchor copied from a shared note (resource, time or page), `editedAt`.
- **Formatting:** text is never HTML. Rendered by React with `**bold**`, `*italic*`, `` `code` ``,
  line breaks, `$maths$` (KaTeX, as in notes) and links for `12:34` / `1:02:03` (jump the lecture's
  first video, else audio) and `p.14` / `ص14` (open the first document at that page). Same jump
  mechanism as notes (`studyBus`).
- **Image:** one per post, JPEG/PNG/WebP, ≤ 5 MB, stored like other files and served by
  `/api/files/[id]` only to users who can see the lecture. **EXIF is stripped from JPEGs** (phone
  photos carry GPS) by dropping APP1 segments — byte-level, no new dependency.
- **Permissions:** everyone who can see the lecture can post and reply. Authors edit/delete their
  own posts. Admin (all courses) and instructors (own courses) can pin and delete any post. The
  question's author or staff mark one reply as the answer. Deleting a top-level post deletes its
  replies.
- **Order:** pinned first, then newest first; replies oldest first.
- **Rate limit:** 20 posts per 10 minutes per user (SPEC §9), same in-memory limiter as login.
- **Unread badge:** `DiscussionSeen(user, lecture, seenAt)`; unread = posts by others after `seenAt`.
  Opening the lecture's discussion updates `seenAt`. Badge on lecture cards (course page).
- **Freshness:** refresh on window focus and every 60 s while the lecture page is open.
- **Share a note:** a "Share" button on each note creates a post with the note's text and its
  anchor (shown as the `12:34` / `p.14` link). The note itself stays private and unchanged.

### Notifications (SPEC §7.8)
- `Notification(user, kind, lecture?, post?, assignment?, createdAt, readAt)` with a unique key per
  (user, kind, target) so nothing is sent twice.
- **New lecture:** when a lecture becomes published (created published, or draft → published), for
  every active user whose "my courses" includes its course; users with no selection get all courses
  (same rule as Home).
- **Reply to my post:** when someone else replies to a top-level post, its author is notified.
- **Deadline within 24 h:** created lazily when the user loads any page (no scheduler): published,
  not done, in my courses, due in the next 24 h.
- Bell with unread count in the header (both layouts); `/notifications` lists the last 60 days and
  marks them read on open. Older ones are deleted by the existing nightly housekeeping.

### Search (SPEC §7.7)
- One FTS5 table (raw SQL migration) with rows for lectures (title + objectives + summary), notes
  (owner only) and posts. Kept up to date by the services that change those things; rebuilt in full
  if empty at start.
- **Arabic normalisation** in the app before indexing and querying: remove tashkeel and tatweel,
  unify أ إ آ → ا, ة → ه, ى → ي. Prefix matching (`term*`), so partial words match.
- Results filtered on the server by what the user may see (published lectures or courses they
  manage; their own notes only). Grouped as Lectures / My notes / Discussion with a short snippet.
- Search opens from a header icon (both layouts) to `/search?q=`.

### Revision mode (SPEC §7.5)
- `/courses/[id]/revision`: pick lectures (all with a pack ticked by default), then one session of
  every quiz question from them plus their **due** flashcards, shuffled together.
- Flashcard answers update Leitner boxes as usual. Quiz answers in revision are **not** saved as
  lecture attempts (a mixed session is not a lecture score). End screen: score per lecture and
  "retry the wrong ones". Can be left at any time.

### PWA and dark theme
- `manifest.webmanifest` (Arabic name, `display: standalone`, theme colours, 192/512 and maskable
  PNG icons drawn once from an SVG and committed).
- A tiny service worker that only shows an offline page. **No caching of lecture content**: it is
  private and changes; cached copies could outlive a logout.
- Theme setting in Settings: System / Light / Dark, saved on the user, rendered on the server as
  `<html data-theme>` so there is no flash. CSS tokens move from the media query to
  `[data-theme=dark]` plus the media query for System.

### Small items carried over from Phase 3
- Quiz options and flashcards get `dir="auto"` so English text in an Arabic interface aligns left.

## Out of scope
The n8n integration endpoint (dropped). Phone push and email. Real-time sockets. Offline reading.
