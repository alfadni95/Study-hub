# Study Hub

A self-hosted study site for a small class. The admin adds courses, lectures and assignments, and
classmates join by invite link to study on their phones, in Arabic or English. An AI assistant
(Claude or Gemini) turns each lecture's slides into a ready-to-use study pack.

**Features**

- **Lectures in one place**: slides (PDF, PowerPoint), audio, video and links, with deadlines for
  assignments
- **AI study packs** for every lecture: objectives, a summary and a general revision sheet, a quiz,
  flashcards, an interactive board, a mind map, an infographic, a detailed step-by-step
  explanation, and a slide-by-slide translation and explanation
- **Managed from an AI assistant**: Claude Code, Gemini CLI, or the Claude and ChatGPT apps
  (through MCP) can read the slides, write the pack and publish it
- **Built for phones**: installable as an app (PWA), dark theme, and full Arabic (right-to-left)
  and English support
- **Studying together**: discussion, notifications, search, notes and a revision mode
- **Simple to run**: one Docker container, one SQLite file, files on disk; no other services

**Built with** Next.js, React, Prisma (SQLite), next-intl, KaTeX and the MCP SDK.

**This repository** holds only the site's code, never the courses, lectures or students' data. Each
deployment keeps its own data on its own server.

The full product description is in [`SPEC.md`](SPEC.md). The site is built in four phases.

| Phase | What | Status |
|---|---|---|
| 1 — Core | Login, invites, roles, courses, lectures, slides, audio, links, assignments and deadlines, Arabic/English, Docker | **done** |
| 2 — Video and personal study | Video upload and compression, resume position, notes, storage panel, backups | **done** |
| 3 — Study pack and Claude Code | Admin API, `tools/hub`, skills, quiz, flashcards, board | **done** |
| 4 — Community and polish | Discussion, notifications, search, revision mode, PWA, dark theme | in progress |

One container, one SQLite file, files on disk. No other services.

---

## Deploy on Coolify

You need a VPS with [Coolify](https://coolify.io) installed and a domain (or sub-domain) pointing to it.

1. **Connect GitHub** (once): Coolify → **Sources** → **+ Add** → **GitHub App** → follow the steps and
   give it access to this repository.
2. **Create the app**: **Projects** → your project → **+ New** → **Private Repository (with GitHub App)**
   → choose this repository, branch `main`.
3. **Build Pack**: choose **Dockerfile**. Leave "Base Directory" as `/`.
4. **Port**: set **Ports Exposes** to `3000`.
5. **Domain**: enter your address with `https://`, e.g. `https://hub.example.com`.
6. **Storage**: open **Persistent Storage** → **+ Add** → **Volume Mount**
   - Name: `study-hub-data`
   - Destination Path: `/data`

   Everything the site stores (database, uploaded files) lives here. Without it, data is lost on
   every redeploy.
7. **Environment Variables** — add these:

   | Name | Value |
   |---|---|
   | `APP_URL` | the same address as step 5, e.g. `https://hub.example.com` (no `/` at the end) |
   | `SESSION_SECRET` | a long random text — run `openssl rand -hex 32` and paste the result |
   | `ADMIN_EMAIL` | your email; this becomes the first admin account |
   | `ADMIN_PASSWORD` | a password of 8+ characters for that account |

   Optional:

   | Name | Default | Meaning |
   |---|---|---|
   | `MAX_UPLOAD_MB` | `500` | largest PDF / PowerPoint / audio file |
   | `MAX_VIDEO_UPLOAD_GB` | `4` | largest video file |
   | `KEEP_ORIGINAL_VIDEO` | `false` | `true` keeps the uploaded video next to the compressed one (uses much more disk) |
8. **Health check**: nothing to set — the image has its own check on `/api/health`.
9. Press **Deploy**. The first build takes several minutes (it installs LibreOffice and ffmpeg).

When it is running, open your address, log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, and change the
password under **Account**.

**Updates:** with "Auto Deploy" on (the default for GitHub App sources), every push to `main`
redeploys the site. Database changes are applied automatically at start.

**Notes**
- Avoid redeploying while a video is being compressed (Admin → Processing jobs): the compression
  starts again from the beginning after the restart. An upload in progress is not lost — it
  continues after the restart.
- `APP_URL` must match the address people use, including `https://`. If it does not, logins and
  uploads are refused.
- The admin account is created only once, on the first start with an empty database. Changing
  `ADMIN_PASSWORD` later does not change the password.
- If the domain is behind Cloudflare's proxy, uploads above 100 MB are blocked by Cloudflare's free
  plan. Use "DNS only" for this domain or keep files smaller.

## Using the site

- **Invite classmates:** Admin → Invites → choose role, validity and number of uses → *Create link* →
  send the link (it is shown once). There is no public sign-up.
- **Add a course:** Manage → *New course* (admins only). Instructors can be assigned per course.
- **Add a lecture:** Manage → course → *New lecture*: number, title, date, and pick all the files at
  once (PDF, PowerPoint, audio). PowerPoint files are converted to PDF in the background.
- **Add a video:** Manage → course → lecture → *Video*. The upload is sent in small pieces: if the
  connection drops it continues by itself, and if you close the page you can choose the same file
  again to continue. Afterwards the video is compressed in the background (720p); progress is shown
  on the lecture and under Admin → Processing jobs. One video is compressed at a time.
- **A recording in two parts:** upload each part as a video of the same lecture. Once all are ready,
  the lecture's management page shows *Merge the videos into one*: the parts are joined in the order
  shown (set it with the arrows first) and students see one video. Parts in the same format are
  joined in seconds without re-encoding; different formats are re-encoded (minutes). The parts are
  deleted after a successful merge; if it fails they stay unchanged. Notes on later parts lose their
  moment.
- **Add an assignment:** Manage → course → *New assignment*. The due time is Riyadh time. Choose its
  *Related lecture* and it also shows on that lecture's page (*Homework*, in the Practice tab): a PDF
  attachment opens in the slide viewer (attach just the problem pages), other files are downloads,
  and a small line shows the time left and the due date with the "done" tick. Drafts show only to
  staff.
- **Overview in two languages and «ملخص عام»:** when Claude Code adds the overview in the other
  language, the overview card gets a «ع | EN» switch (it opens in the site's language and remembers
  each reader's choice on their device). «ملخص عام» (General summary) is a revision sheet of the
  whole lecture in the Learn tab, in both languages with the same switch. Neither is needed
  for a lecture to be READY.
- **Infographic and mind map:** two extra study-pack cards in the Learn tab of the lecture page,
  after the board. The infographic is one portrait image (Claude Code designs it and uploads it,
  or upload your own PNG/JPG/WebP up to 8 MB on the lecture's management page, where you can also
  delete it); students view it full width and download it. The mind map is an interactive HTML page
  in the same sandboxed frame as the board. Neither is needed for a lecture to be READY.
- **«الشرح المفصّل» (Detailed explanation):** a long interactive lesson of the whole lecture, slide
  by slide, in the Learn tab after the overview, opened full screen (the general summary stays):
  every derivation step, diagrams, simulations, worked examples, and questions to open and check. It
  is an HTML page in the same sandboxed frame as the board (up to 3 MB); its maths is written as
  LaTeX and rendered ahead of time with `node tools/render-math.mjs` (KaTeX, fonts included).
  Optional for READY.
- **Paste an interactive board, mind map, detailed explanation, questions or flashcards yourself:** Manage → course →
  lecture → *Add content by pasting*. A board, mind map or explanation is a full HTML page (inline CSS/JS, no localStorage or cookies);
  questions and flashcards are JSON in the format shown under each box. Each is checked like an
  upload from Claude Code, published to students at once, and replaces the same part if it exists.
  Pasting does not mark the lecture as waiting for Claude.
- **Deactivate a user / reset a password:** Admin → Users.

- **Storage and backups:** Admin → Storage shows the space used by videos and other files and warns
  when the disk is more than 80% full. A copy of the database is made every night (the last 7 are
  kept) and can be downloaded there.

For students: the lecture page has four tabs — *Lecture* (player, slides, links), *Learn*
(explanation, summaries, board, mind map), *Practice* (quiz, flashcards, homework) and *Discuss* (my
notes, discussion) — and on wide screens the slides stay beside the other tabs. The player remembers
where they stopped and their chosen speed on every device; *Add note* pins a note to the current
moment of a recording or the current slide, tapping a note jumps back there, and notes can be
exported as a Markdown file per lecture or per course. Notes are private — nobody else can read
them, including the admin.

**Discussion** (the Discuss tab of every lecture): posts with one level of replies, maths with `$...$`,
`**bold**`, `*italic*` and `` `code` ``, and one photo per post (up to 5 MB; the location data phones
store in photos is removed). Writing `12:34` moves the lecture's recording there and `p.14` (or
`ص14`) opens the slides at that page. A post can be marked as a question; its author or the staff
mark one reply as the answer. Staff pin and delete posts in their courses. The share button on a
note posts a copy with its moment. Lecture cards show how many new posts there are.

**Notifications** (bell): a new lecture in my courses, a reply to my post, a deadline within 24 hours.
They are kept 60 days. **Phone notifications** (Web Push): each student can turn them on per device in
Account (Home invites once), and the same three notifications then reach the phone even when the browser is
closed. The VAPID keys are generated on first use and kept in the database (so backups keep them); a device
the push service no longer knows (404/410) is forgotten. Deadline reminders are created hourly for everyone.
On iPhone it works only once the site is added to the Home Screen (iOS 16.4+). No setup is needed.

**Search** (magnifier): lecture titles, objectives and summaries, my own notes, and the discussion.
Arabic is matched without diacritics and with any form of alef, so «احمد» finds «أحمد».

**Revision mode** (course page): pick lectures, then go through all their questions and due
flashcards mixed in one session. Cards move on as usual; the questions are not saved as a lecture score.

**On the phone:** open the site and choose *Add to Home Screen* (iPhone: Share menu; Android: the ⋮
menu or the install prompt). **Theme:** Account → Appearance: automatic, light or dark; it follows
the account to every device.

Roles: **admin** (everything), **instructor** (edits the courses they are assigned to, pins and
deletes posts in them), **student** (views, marks things done, takes part in discussions).

## Managing the site from Claude Code

Claude Code can add lectures, write their study packs (objectives, summary, board, quiz,
flashcards, general summary, overview translation, slide-by-slide translation and explanation,
mind map, detailed explanation and infographic image), add assignments and handle error reports. It does this through `tools/hub`, a small
command-line tool in this repository that talks to the site's admin API. It works from any machine
with Node.js 18+, your laptop or the server.

**1. Create a token.** Admin → API tokens → give it a name (e.g. "my laptop") → *Create token* →
copy it now; it is shown only once. A token can do everything an admin can, so keep it secret.
If it leaks, press *Revoke* next to it. It also stops working if its admin is deactivated.

**2. Tell the tool where the site is.** For the current terminal:

```bash
export HUB_URL=https://hub.example.com
```

```bash
export HUB_API_TOKEN=shk_...
```

To have them in every Claude Code session for this project, put them in
`.claude/settings.local.json` (not committed — it is in `.gitignore`):

```json
{
  "env": {
    "HUB_URL": "https://hub.example.com",
    "HUB_API_TOKEN": "shk_..."
  }
}
```

`HUB_URL` is the same address as `APP_URL`, without a trailing `/`.

**3. Check it works.** From the repository root:

```bash
tools/hub courses
```

You should see your courses. `tools/hub help` lists every command; add `--json` to any command
for raw output.

**4. Use the skills.** In Claude Code, inside this repository:

| Command | What it does |
|---|---|
| `/add-lecture` | Give it the file(s) and the course: it creates the lecture, uploads the files, and publishes the study pack |
| `/process-pending` | Writes the study pack for every lecture uploaded with *Generate study pack* ticked |
| `/regenerate` | Redoes one part of one lecture, e.g. "harder quiz for DSP lecture 4" |
| `/fix-reports` | Checks each error report from students against the slides, then fixes or dismisses it |
| `/add-assignment` | From a plain sentence: "DSP homework 3, due Thursday 23:59, file attached" |

Example: *"/add-lecture ~/Downloads/dsp-lecture-5.pdf for DSP"*.

**Notes**
- Study packs are written from the slides (PDF or PowerPoint) only, never from audio or video.
- A pack is checked before it is saved. If something is wrong (for example a summary over 80
  words), it is not saved and the reason is shown. A pack already published stays as it was;
  a lecture with no pack yet is marked *rejected* so you can see it needs another try.
- Re-writing the quiz or flashcards keeps students' progress on the items whose text did not change.

## Managing the site from Gemini CLI

[Gemini CLI](https://github.com/google-gemini/gemini-cli) can do the same work as Claude Code
above (add lectures, write study packs, add assignments, fix error reports). It uses the same
`tools/hub` and the same five skills: Gemini reads them from `.agents/skills/`, which points to
`.claude/skills/`, so there is one copy to keep up to date. `GEMINI.md` gives it the site's rules.

**1. Install Gemini CLI** (needs Node.js 20+) and sign in with your Google account the first time:

```bash
npm install -g @google/gemini-cli
```

**2. Give it the site's address and a token.** Create a token in Admin → API tokens (as in the
Claude Code section), then copy the example file and fill in both lines:

```bash
cp .gemini/.env.example .gemini/.env
```

`.gemini/.env` is never committed. Gemini CLI reads it instead of the site's own `.env`.

**3. Start it in this repository** and answer *Trust folder* when asked (it ignores the project's
skills in a folder it does not trust):

```bash
gemini
```

Check it with `/skills list`: you should see the five skills. If you see none (it happens on
Windows when git does not create the `.agents/skills` link), link them once:

```bash
gemini skills link .claude/skills --consent
```

**4. Ask in plain words**, in Arabic or English, for example *"add ~/Downloads/dsp-lecture-5.pdf to
DSP"* or *"process the pending lectures"*. Gemini picks the matching skill and asks you before
running each command.

**Optional: stop the confirmation for `tools/hub`.** Gemini asks before every shell command.
To allow `tools/hub` without asking, create `~/.gemini/policies/study-hub.toml` on your computer
(rules inside a project are not supported by Gemini CLI yet):

```toml
[[rule]]
toolName = "run_shell_command"
commandPrefix = "tools/hub"
decision = "allow"
priority = 100

[[rule]]
toolName = "run_shell_command"
commandPrefix = "node tools/hub"
decision = "allow"
priority = 100
```

This lets Gemini change the site without asking each time (the token can do everything an admin
can), so add it only if you are comfortable with that.

## Managing the site from the Claude app (also on a phone)

The site has an MCP server at `/api/mcp`. Assistant apps that support custom MCP connectors can
use it to read a lecture's slides, write and publish study packs, add assignments and handle
error reports — from the phone too. It uses the same API tokens and the same checks as `tools/hub`.
Files (slides, recordings) are still uploaded on the site.

**Claude** (web, desktop, Android, iPhone):

1. Create a token on the site: Admin → API tokens → name it e.g. "Claude app" → copy it.
2. On claude.ai in a browser: **Settings → Connectors → Add custom connector**.
   - Name: `Study Hub`
   - URL: your site's address followed by `/api/mcp`, e.g. `https://study-hub.example.com/api/mcp`
   - Request headers: `Authorization` = `Bearer shk_...` (the token from step 1)
3. In a chat (in the browser or the app), turn the *Study Hub* connector on, then ask, e.g.
   *"اكتب حزمة المذاكرة للمحاضرة 4 من مقرر IMS وانشرها"*. Claude reads the slides page by page,
   checks the pack before publishing, and reports what it published.

Custom connectors depend on your Claude plan. Anyone with the token can change the site as an
admin: keep it to yourself, and revoke it (Admin → API tokens) if it leaks.

**ChatGPT** (custom GPTs and their actions stop on 11 December 2026; use this instead):

ChatGPT cannot send an `Authorization` header, so it uses a secret address that contains the token:
`https://study-hub.example.com/api/mcp/k/shk_...`. **That address is a password**: whoever has it can
manage the site as an admin. Give ChatGPT its own token (e.g. "ChatGPT") so you can revoke just that
one if the address leaks.

1. Create a token on the site: Admin → API tokens → name it "ChatGPT" → copy it.
2. On chatgpt.com in a browser: Settings → Apps (or Connectors) → Advanced settings → turn on
   **Developer mode**, then **Create** (the names of these menus change from time to time).
   - Name: `Study Hub`
   - MCP server URL: `https://study-hub.example.com/api/mcp/k/` followed by the token
   - Authentication: **No authentication**
3. In a chat, choose the *Study Hub* connector (the + button → Developer mode) and ask as above.
   ChatGPT asks you to confirm before every tool that changes the site.

Which plans allow custom connectors, and whether they may change data, is decided by OpenAI and
changes over time.

**Gemini app:** it connects to MCP servers only in some countries for now.

## Keeping a copy of the data

**Database:** Admin → Storage → Backups. A copy is made every night around 03:00 (Riyadh) and the
last 7 are kept; press a file name to download it. These copies are safe to take while the site is
running.

**Uploaded files (videos, slides, audio) are not in those backups.** They live in the `/data`
volume under `uploads/`. To copy them off the server, find the volume and copy the folder:

```bash
docker volume ls | grep study-hub-data
```

```bash
sudo rsync -a /var/lib/docker/volumes/<volume-name>/_data/uploads/ /root/study-hub-uploads/
```

To copy them to your own computer instead, run this on your computer:

```bash
rsync -a root@<server-ip>:/var/lib/docker/volumes/<volume-name>/_data/uploads/ ./study-hub-uploads/
```

Running the same command again later only copies what is new.

To restore on a new server: put a downloaded backup at `/data/db.sqlite` and the files back in
`/data/uploads/` while the app is stopped, then start it.

## Working on the code

Needs Node.js 22. For PowerPoint conversion on your machine, install LibreOffice (`soffice`); for
video, install `ffmpeg`.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npx prisma migrate deploy
```

```bash
npm run dev
```

Then open http://localhost:3000 and log in with the admin from `.env`.

| Command | What it does |
|---|---|
| `npm test` | unit and route tests (permissions, file access, uploads, deadlines, jobs) |
| `npm run build` | production build |
| `node tests/e2e/phase1.mjs` | full browser run against a running, freshly created site (needs Playwright installed) |
| `node tests/e2e/phase2.mjs` | the same for video upload, compression, resume and notes (also needs ffmpeg) |
| `node tests/e2e/phase3.mjs` | the same for API tokens, `tools/hub`, study pack checks, board sandbox, quiz, flashcards and reports |
| `node tests/e2e/phase4.mjs` | the same for discussion, notifications, search, revision mode, dark theme and installing |
| `node tests/e2e/course-files.mjs` | the same for course files (reference books, summaries): upload, viewer with page memory, access |
| `node tests/e2e/offline.mjs` | the same for saving files on the device: resumable download, playing with files unreachable, My downloads, two accounts (needs ffmpeg) |
| `node tests/e2e/summary.mjs` | the same for the overview in two languages and the general summary: `tools/hub` parts, the «ع \| EN» switch shared by both cards and remembered, storage blocked, HTML kept as text, reports keeping the version read |
| `node tests/e2e/slidenotes.mjs` | the same for «ترجمة وشرح» in the PDF viewer: `tools/hub` dry run and publish, the panel following the viewer's arrows and page box, pages without an entry, HTML kept as text, open until the student closes it (remembered), storage blocked, reports, English labels |
| `node tests/e2e/visuals.mjs` | the same for the infographic and mind map: `tools/hub` upload, replacing and deleting the image on the management page, the student's cards, download, the sandboxed mind map, reports |
| `node tests/e2e/explainer.mjs` | the same for the detailed explanation: maths rendered by `tools/render-math.mjs` and back to LaTeX, `tools/hub` upload, the card above the general summary, the sandboxed page opened full screen, reports, deleting it on the management page |
| `node tests/e2e/homework.mjs` | the same for homework on the lecture page: problem pages in the viewer without page memory, download chips, time left and due date, done tick, drafts for staff only |
| `node tests/e2e/push.mjs` | the same for phone notifications: Home invitation, turning on/off in Settings, a pushed message shown by the service worker, blocked/unsupported/iPhone notes, saved files kept when the worker updates (uses the full Chromium in new headless mode) |
| `node tests/e2e/redesign.mjs` | the same for the look and navigation: side rail and tab bar, Home with the week strip, a course's signal following the lectures done, lecture titles never cut, assignment groups, no sideways scroll at phone and laptop width in both languages, long names on a small phone |
| `node tests/e2e/lecture.mjs` | the same for the lecture page: tabs, links and Back, keeping your place in each tab, the full-screen explanation (its contents links, Back, arriving late) and slides, two columns on wide screens, unread posts, finishing the lecture, old links to a part |
| `node tests/e2e/pages.mjs` | the same for the other pages: login and invite, the account page, notifications marked new for the whole visit, search results, a revision session, manage and admin keeping their order |
| `npx prisma migrate dev --name <name>` | create a migration after editing `prisma/schema.prisma` |

Where things are:

```
prisma/schema.prisma      database tables
src/lib/                  auth, permissions, files, jobs, dates
src/lib/services/         the rules (who may do what) — everything here is covered by tests
src/lib/actions/          thin server actions called by the forms
src/app/(public)/         login, invite
src/app/(app)/            pages for logged-in users
src/app/api/              health, upload, file download
src/i18n/                 Arabic and English texts
tools/hub                 command-line tool for the admin API (see "Managing the site from Claude Code")
.claude/skills/           the Claude Code skills (/add-lecture, /process-pending, …)
```

## License

[MIT](LICENSE)
