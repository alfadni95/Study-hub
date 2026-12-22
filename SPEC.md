# Study Hub — Build Spec for Claude Code (v2)

A small, private study platform for one master's cohort. The admin (a student) adds lectures;
**Claude Code generates the study material for each lecture and publishes it through the site's
API**; classmates log in to watch, read, practise, take notes and discuss.

Read this whole file before writing code. Build **phase by phase** and stop for review after each phase.

---

## 1. Intent

- **Why:** course material is scattered (PDFs, PowerPoints, voice recordings, video recordings).
  Classmates need one place where every lecture is ready to study — with objectives, a very short
  summary, an interactive page, questions and flashcards — and where they can see what is due.
- **Who:** about 10–60 students in one cohort, mostly on phones. One admin. A few instructors, optional.
- **Success:**
  - The admin hands Claude Code a lecture file and says which course it belongs to. A few minutes
    later the lecture is live in the web app with its full study pack, without touching the admin UI.
  - A classmate opens the site on a phone, sees the next deadlines and "continue where you left
    off", and reaches any lecture in two taps.

## 2. Goals, non-goals, anti-goals

**Goals**
- Courses → lectures → resources, with assignments and due dates.
- A generated **study pack** per lecture: objectives, short summary, interactive board, quiz, flashcards.
- The site is manageable end to end from Claude Code (admin API + CLI + project skills).
- Videos hosted on the platform, with per-student resume position and timestamped notes.
- A discussion area under every lecture.
- Three roles: admin, instructor, student. Private, invite-only.
- Arabic and English interface with a language switch (RTL and LTR).
- One Docker container on a VPS managed by Coolify.

**Non-goals (do not build)**
- Assignment submission, grading, or gradebooks. Students submit through the university's system;
  this site only shows the assignment and its deadline. Quizzes are self-check only.
- Private messaging, email sending, payments, public sign-up.
- Calling an AI API from the server. All generation happens in Claude Code, outside the app.
- Adaptive-bitrate streaming (HLS/DASH). One compressed MP4 per video is enough.
- A native mobile app.

**Anti-goals (these would make it a failure)**
- Feeling like a heavy LMS: many menus, many clicks, long forms.
- Material visible to anyone without a login.
- AI-generated content shown without a label, or with no way to report a mistake.
- Anything that needs regular server maintenance to keep working.

## 3. Stack (decided — keep it this simple)

- **Next.js** (App Router, TypeScript), current stable version.
- **SQLite** with **Prisma**; SQLite FTS5 for search. One database file.
- **Files on local disk** under one data directory (a Docker volume).
- **Tailwind CSS**. **next-intl** (or equivalent) for Arabic/English.
- **pdf.js** (e.g. `react-pdf`) for PDFs — the browser's built-in viewer does not work inline on phones.
- **KaTeX** for maths (`$...$`) in summaries, quizzes, flashcards, notes and discussion. This is an
  electrical and computer engineering cohort; formulas are everywhere.
- **LibreOffice headless** (PowerPoint → PDF) and **ffmpeg** (video compression) inside the image.
- Auth: email + password, database sessions in httpOnly cookies. No third-party login.
- Validation of all API input with a schema library (e.g. zod).

Use current stable versions and check each library's current docs rather than relying on memory.
Do not add services (Redis, Postgres, S3, queues) — everything runs in the one container, with a
simple in-process job runner (one heavy job at a time).

## 4. Roles and access

| Action | Admin | Instructor | Student |
|---|---|---|---|
| View courses, lectures, resources, assignments | ✔ | ✔ | ✔ |
| Personal progress, notes, quiz attempts, flashcard state | ✔ | ✔ | ✔ |
| Post and reply in lecture discussions; report a content error | ✔ | ✔ | ✔ |
| Create/edit lectures, resources, assignments, study packs | all courses | own courses | ✘ |
| Pin / delete any discussion post | ✔ | own courses | ✘ |
| Courses, users, invites, API tokens, storage, backups | ✔ | ✘ | ✘ |

- **No open registration.** The admin creates invite links (role, expiry, max uses).
- The first admin is seeded from environment variables on first start.
- The admin can deactivate a user and reset a password.
- Every page, API call and file download requires a logged-in, active user (or a valid API token).
  Check the role on the server for every mutation.

## 5. Content model

```
Course
 └─ Lecture (number, title, date, published?, pack status)
     ├─ Resources (ordered): DOCUMENT · AUDIO · VIDEO · LINK
     ├─ Study pack (generated): objectives · summary · board · quiz · flashcards
     ├─ Discussion (posts and replies)
     └─ per student: done mark, last position, notes, quiz attempts, flashcard state
 └─ Assignment (title, description, attachments, due date-time, optional "submit here" URL,
                optional lecture link, published?)
```

### 5.1 Resources

- **DOCUMENT** — PDF or PowerPoint. Store the original. Convert `.ppt/.pptx` to PDF in the
  background (`soffice --headless --convert-to pdf`, 120 s timeout) and show the PDF. Always offer
  "Download original". Remember each student's last page.
- **AUDIO** — uploaded recording (mp3, m4a, wav, ogg). Player with speed control. When a lecture has
  a document and audio, keep the audio player **sticky** so students listen while turning slides.
- **VIDEO** — **uploaded to the platform** (a link is still allowed as an alternative).
  - Uploads are **resumable and chunked** (e.g. the tus protocol) — files can be several GB and the
    admin may be on an unstable connection. Limit set by `MAX_VIDEO_UPLOAD_GB`.
  - After upload, compress in the background with ffmpeg: H.264 + AAC MP4, at most 720p,
    CRF about 26–28, `-movflags +faststart`, plus a poster thumbnail. One job at a time, low
    priority. Show "processing" with progress. Delete the original after success unless
    `KEEP_ORIGINAL_VIDEO=true`. If the upload is already a web-playable MP4, it can be watched
    while the compressed version is prepared.
  - Player: a visible **speed button** with 0.75×, 1×, 1.25×, 1.5×, 1.75× and 2×. The chosen
    speed is remembered per student across lectures and devices, the voice pitch stays natural at
    any speed, and the same control is used for audio recordings. Also skip ±10 s and full screen.
    Resume position and note timestamps always use the real video time, not the sped-up time.
- **LINK** — label + URL, opens in a new tab (e.g. a NotebookLM notebook; it cannot be embedded).

Files: accept by extension and sniffed type; store under random names outside the public folder;
serve only through an authenticated route with HTTP Range support (needed for seeking).

### 5.2 Study pack (generated by Claude Code, stored by the app)

| Part | Format | Shown as |
|---|---|---|
| Objectives | 3–6 short bullets | Learn tab of the lecture page |
| Summary | **very short**: at most 80 words | under the objectives |
| Board | one self-contained HTML file | sandboxed interactive page, opened full screen from its card |
| Quiz | JSON, 10–15 multiple-choice questions | built-in quiz player |
| Flashcards | JSON, 20–30 cards | built-in flashcard player |

```jsonc
// Quiz item
{ "question": "…", "options": ["…","…","…","…"], "answer": 2,
  "explanation": "…", "difficulty": "easy|medium|hard", "source": { "page": 14 } }
// Flashcard
{ "front": "…", "back": "…", "source": { "page": 9 } }
```

- **Every question and card carries the slide/page it came from.** The UI shows "See slide 14",
  which opens the document at that page.
- **Board** is untrusted HTML: iframe with `sandbox="allow-scripts allow-popups"`, never
  `allow-same-origin`. It must still load when the sandbox stops cookies being sent (inject via
  `srcdoc` or a short-lived signed URL). It opens full screen inside the page; the close button or
  Back returns to the lecture, and what the student did in it stays until they leave the page.
- **Quiz player:** one question at a time, instant feedback with the explanation, score at the end,
  "retry the ones I got wrong". Attempts are saved per student and are private.
- **Flashcard player:** tap to flip; "Again / Got it" with simple spaced repetition (Leitner boxes)
  saved per student; shuffle; auto text direction per card.
- Everything generated shows a small **"AI-generated"** label and a **"Report an error"** button on
  each question, card and the summary. Reports go to a list the admin (and Claude Code) can work through.
- The pack is **published automatically** when Claude Code uploads it. Lecture pack status:
  `none → pending → ready` (`failed` with a reason if validation rejects it).
- The server validates every pack against the schema and rejects invalid ones with a clear message.

### 5.3 Personal study state (per student, private)

- **Resume:** save the position of each video and audio every ~10 s and on pause/leave; reopen at
  that point with a "Continue from 23:41" hint. Show a watched-progress bar on lecture cards.
- **Timestamped notes:** while watching or listening, "Add note" captures the current time; on a
  document it captures the current page. Notes list sits beside/below the player; tapping a note
  jumps to that moment. Notes support maths. Edit, delete, and **export my notes** for a lecture or
  a whole course as Markdown.
- A note can be **shared to the discussion** in one tap (it becomes a post that keeps its timestamp).
- Lecture "done" mark; assignment "done" mark; "my courses" selection.

### 5.4 Discussion (under every lecture)

- Posts with one level of replies. All students can post. Names are shown.
- Basic formatting, maths, and one image per post (e.g. a photo of handwritten working, size-limited).
- Writing a time like `12:34` or `p.14` becomes a link that jumps the player or document there.
- A post can be marked as a **question**; the author or staff can mark a reply as the **answer**.
- Edit/delete own posts; staff can pin and delete. Unread count badge on the lecture card and on the
  Discuss tab. Posts count as read once the discussion is on screen, not when the lecture opens.
- No real-time sockets needed — refresh on focus and a light poll is fine.

## 6. Managing the site from Claude Code

The admin should rarely need the admin screens. Build these three pieces:

1. **Admin API** (`/api/admin/v1/...`), authenticated with a bearer **API token** created in the
   admin screen (stored hashed, revocable, shown once). Covers: list/create courses; create/update
   lectures; upload resources (including resumable video upload); get a lecture's document as PDF;
   put a study pack; create/update assignments; list lectures with pack status `pending`; list and
   resolve error reports; storage summary.
2. **CLI** — `tools/hub` in the repo, a thin wrapper over that API, configured with `HUB_URL` and
   `HUB_API_TOKEN`. Examples: `hub courses`, `hub lecture create`, `hub upload`, `hub pack put`,
   `hub pending`, `hub reports`, `hub assignment create`. Works from any machine (laptop or the VPS).
3. **Project skills** in `.claude/skills/<name>/SKILL.md` (each becomes a `/name` command):
   - **`/add-lecture`** — given file(s) and a course: create the lecture, upload the files, wait for
     conversion, then run the same steps as `/process-pending` for it.
   - **`/process-pending`** — for each lecture marked `pending` (e.g. files were uploaded through the
     web form with "Generate study pack" ticked): fetch its PDF, read it, generate the five parts,
     validate, upload, and report what was published.
   - **`/regenerate`** — redo one part of one lecture (e.g. "harder quiz", "shorter summary").
   - **`/fix-reports`** — go through reported errors, check each against the lecture, correct or dismiss.
   - **`/add-assignment`** — from a plain sentence ("DSP homework 3, due Thursday 23:59, file attached").

**Generation rules (put these in the skills):**
- Use only what is in the lecture's own material. Do not add outside facts. If the slides are thin,
  produce fewer items rather than inventing content.
- Write in the lecture's language. Keep technical terms as the lecture uses them.
- Read long PDFs in page ranges. Record the source page for every question and card.
- Quiz: mix of recall, understanding and short calculation; one clearly correct option; plausible
  distractors; an explanation that teaches. About 30% easy, 50% medium, 20% hard.
- Summary at most 80 words. Objectives start with a verb ("Derive…", "Explain…").
- Board: single HTML file, inline CSS/JS, responsive for phones, no localStorage, cookies or login,
  external files avoided. Sections: key ideas, worked examples, a visual or interactive element
  where the topic allows (e.g. a slider that changes a plot), and a short self-check.
- Generation is from the **slides/PDF only** — Claude Code does not listen to audio or video.

Unattended automation (e.g. a scheduled run of `/process-pending` on the VPS) is optional and not
part of this build; the skills must work well when run by hand first.

## 7. Screens

Mobile first. Everything reachable in two taps from Home.

1. **Login** and **Accept invite** — the form beside (on phones under) a screen with the six course signals.
   Nothing about the courses is shown before login.
2. **Home**
   ```
   ┌──────────────────────────────┐
   │ Continue where you left off  │  the course's colour
   │ Sampling theorem             │
   │ Lecture 7 · Signals          │
   │ ●──●──●──◯──○   its signal   │
   │ 23:41 / 52:10     [Continue] │
   ├──────────────────────────────┤
   │ This week                    │
   │ Mon Tue Wed Thu Fri Sat Sun  │  a deadline shows on its day
   │ [DSP] HW3        in 2 days ☐ │
   ├──────────────────────────────┤
   │ My courses  [DSP][Control]…  │
   ├──────────────────────────────┤
   │ New this week                │
   │ [NET] Routing · Lecture 5  ✦ │
   └──────────────────────────────┘
   ```
   With nothing to continue, the first lecture not done yet. At most two overdue assignments (a line
   says how many more), then what is due next; colours for "due within 48 h" and "overdue".
3. **Course page** — the course's signal with a point per lecture (filled when done, tap to open);
   lectures list (number, full title, what exists, watched bar, done tick, unread discussion badge);
   assignments; course files; **Revision mode** button.
4. **Lecture page** — a header in the course's colour (full title, "I finished this lecture"), then tabs
   that stay in reach while scrolling. A tab with nothing in it is not shown:
   - **Lecture:** player, slides, links.
   - **Learn:** objectives and summary, detailed explanation, board and mind map, infographic, general summary.
   - **Practice:** quiz, flashcards, homework.
   - **Discuss:** my notes, the discussion (with its unread count).

   From 1280 px the slides and player stay beside the other tabs. The open tab is in the address (`#learn`),
   so Back and links to a part work. Previous/next lecture.
5. **Revision mode** (per course) — choose lectures, then a mixed session of their quiz questions
   and due flashcards, asked as on the lecture page. The result is per lecture. Built for the week
   before an exam.
6. **Assignments** — grouped as overdue, this week, later; done ones apart; filter by course.
7. **Search** — across lecture titles, objectives, summaries, my notes and discussion. Each result shows
   its course's tag and the full title.
8. **Notifications** (bell) — new lecture in my courses, reply to my post, deadline within 24 h. Opening
   the list marks them read; the new ones stay marked «New» until the student leaves it.
9. **Manage** (admin; instructors for their courses) — course, lecture (one form, several files at
   once, "Generate study pack" checkbox → `pending`), assignment, drag to reorder.
10. **Admin** — users, invites, API tokens, error reports, processing jobs, storage, backup download.
11. **Account** — one list: language, theme, my courses, downloads, phone notifications, password; log out.

Navigation: on phones a bottom bar (home, courses, assignments, account; manage for staff) with search
and notifications at the top; from 1024 px a side rail with the same sections and my courses.

Look: ink on white (or the dark theme); colour belongs to courses only. Each course has a **channel**, one
of six colours with its own signal, given in the order courses were created (`src/lib/signal.ts`).

Also: installable as a **PWA** (home-screen icon, app-like), and **light/dark theme**.

## 8. Language and dates

- Interface in Arabic and English; switch in the account page and the side rail; remembered per user; default Arabic.
- Full RTL for Arabic, LTR for English; use logical CSS properties.
- Content is entered once, in whatever language it is written in; set text direction automatically.
- Self-hosted fonts that cover Arabic and Latin: Alexandria for titles, IBM Plex Sans Arabic for the rest.
- Dates are Gregorian, timezone **Asia/Riyadh**, Latin digits in both languages.

## 9. Security basics

- Passwords hashed with argon2 or bcrypt. Rate-limit login, invite acceptance and posting.
- Session cookies httpOnly, Secure, SameSite=Lax. CSRF protection on browser mutations.
- API tokens: random, stored hashed, admin-only, revocable, last-used time shown.
- Sanitise all user-written content (notes, posts) before rendering. Board HTML only ever runs in
  the sandbox.
- `X-Robots-Tag: noindex`; no public pages except login and invite.
- Never build file paths from user input. Never log passwords, tokens or session ids.

## 10. Deployment (Coolify on a VPS)

- One multi-stage `Dockerfile`. Final image includes LibreOffice, ffmpeg and fonts with Arabic
  coverage (e.g. Noto).
- One persistent volume at `/data`: `db.sqlite`, `uploads/`, `tmp/` (in-progress uploads), `backups/`.
- Run Prisma migrations on start. `/api/health` for the health check.
- Env: `APP_URL`, `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `MAX_UPLOAD_MB` (500),
  `MAX_VIDEO_UPLOAD_GB` (4), `KEEP_ORIGINAL_VIDEO` (false), `TZ=Asia/Riyadh`.
- Nightly SQLite backup into `/data/backups/`, keep 7; downloadable from Admin. Uploaded media is
  **not** in that backup — document in the README how to copy `/data/uploads` off the server.
- Admin storage panel: space used by videos / other files, free space, warning above 80%.
- Clean up abandoned partial uploads after 48 h.
- `README.md` with exact Coolify steps and how to set up `tools/hub` on the admin's machine.

## 11. Phases

Stop after each phase, summarise what was built, and wait for approval.

**Phase 1 — Core**
Auth, invites, roles, courses, lectures, DOCUMENT (PDF + PowerPoint conversion), AUDIO, LINK,
assignments with deadlines, Home, Course, Lecture, Assignments pages, Arabic/English, Dockerfile, README.
*Done when:* a fresh deploy seeds an admin, a student joins by invite, and on a phone-sized screen
sees a lecture's slides and audio and the deadline countdown.

**Phase 2 — Video and personal study**
Resumable video upload, ffmpeg compression, player, resume position, watched progress, timestamped
notes with export, done marks, "my courses", storage panel, backups.
*Done when:* a 2 GB upload survives a dropped connection, the video plays compressed, a student who
leaves at 23:41 returns to 23:41, and tapping a note jumps to its moment.

**Phase 3 — Study pack and Claude Code management**
Admin API, API tokens, `tools/hub`, the five skills, objectives/summary display, board sandbox, quiz
player, flashcard player with spaced repetition, source-page links, AI label, error reports.
*Done when:* running `/add-lecture` with a PDF and a course name results in a published lecture with
all five parts, and an invalid pack is rejected with a readable error.

**Phase 4 — Community and polish**
Discussion, note-to-discussion sharing, notifications, search, revision mode, PWA, dark theme,
instructor accounts scoped to their courses, and `GET /api/integrations/upcoming-assignments`
(token-protected) so an external n8n workflow can send deadline reminders to a group chat.

## 12. Working rules

- Keep it small. Prefer fewer files and fewer dependencies over cleverness.
- Tests for what would hurt if it broke: permissions per role, file access without login, API token
  checks, pack validation, deadline status in Asia/Riyadh, resume-position save/restore.
- Commit after each working feature with a clear message.
- If something here is ambiguous or seems wrong, ask before building around it.

## 13. Left to the builder

Visual design (clean, calm, generous tap targets), exact tables and columns, component structure,
the auth library, the resumable-upload library, the job runner, exact ffmpeg settings, and how the
board iframe is fed.
