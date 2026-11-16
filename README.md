# Study Hub

A small, private study site for one master's cohort. The admin adds courses, lectures (PDF,
PowerPoint, audio, links) and assignments; classmates join by invite link and study on their phones,
in Arabic or English.

The full product description is in [`SPEC.md`](SPEC.md). The site is built in four phases.

| Phase | What | Status |
|---|---|---|
| 1 — Core | Login, invites, roles, courses, lectures, slides, audio, links, assignments and deadlines, Arabic/English, Docker | **done** |
| 2 — Video and personal study | Video upload and compression, resume position, notes, storage panel, backups | not started |
| 3 — Study pack and Claude Code | Admin API, `tools/hub`, skills, quiz, flashcards, board | not started |
| 4 — Community and polish | Discussion, notifications, search, revision mode, PWA | not started |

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

   Optional: `MAX_UPLOAD_MB` (default `500`). `MAX_VIDEO_UPLOAD_GB` and `KEEP_ORIGINAL_VIDEO` are
   for Phase 2.
8. **Health check**: nothing to set — the image has its own check on `/api/health`.
9. Press **Deploy**. The first build takes several minutes (it installs LibreOffice and ffmpeg).

When it is running, open your address, log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, and change the
password under **Settings**.

**Updates:** with "Auto Deploy" on (the default for GitHub App sources), every push to `main`
redeploys the site. Database changes are applied automatically at start.

**Notes**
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
- **Add an assignment:** Manage → course → *New assignment*. The due time is Riyadh time.
- **Deactivate a user / reset a password:** Admin → Users.

Roles: **admin** (everything), **instructor** (edits the courses they are assigned to),
**student** (views, marks things done).

## Keeping a copy of the data

Everything is in the `/data` volume: `db.sqlite` (the database) and `uploads/` (the files).

**Stop the app first** (Coolify → Stop). Copying the database while the site is running can give a
damaged copy. Then find the volume and copy it:

```bash
docker volume ls | grep study-hub-data
```

```bash
sudo rsync -a /var/lib/docker/volumes/<volume-name>/_data/ /root/study-hub-backup/
```

To copy it to your own computer instead, run this on your computer:

```bash
rsync -a root@<server-ip>:/var/lib/docker/volumes/<volume-name>/_data/ ./study-hub-backup/
```

Start the app again when the copy is finished.

Automatic nightly database backups and a download button arrive in Phase 2.

## Working on the code

Needs Node.js 22. For PowerPoint conversion on your machine, install LibreOffice (`soffice`).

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
```
