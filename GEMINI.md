# Study Hub — notes for Gemini CLI

This repository is the Study Hub site. Gemini CLI is used here to **manage the live site** through
its admin API: add lectures and assignments, write study packs, handle students' error reports.
(For changing the site's code, follow `AGENTS.md` and `CLAUDE.md` instead.)

## Talking to the site

- Everything goes through `tools/hub`, a command-line wrapper over the admin API. Run it from the
  repository root. `tools/hub help` lists every command; add `--json` for raw output.
- On Windows run it as `node tools/hub …` (the bare `tools/hub` form needs macOS or Linux).
- It needs `HUB_URL` and `HUB_API_TOKEN`. They come from `.gemini/.env` (see
  `.gemini/.env.example`). If either is missing, stop and ask the user to set them — never ask
  them to paste the token into the chat, and never print it.
- Check the connection with `tools/hub courses` before the first real step.

## Workflows

The site's workflows are Agent Skills in `.agents/skills/` (shared with Claude Code, which reads
the same files from `.claude/skills/`). Use the matching skill and follow it exactly:

| The user wants to… | Skill |
|---|---|
| add a lecture from files (PDF, PowerPoint, audio, video) | `add-lecture` |
| add a homework, lab report or deadline | `add-assignment` |
| generate study packs for lectures marked pending | `process-pending` |
| redo one part of a pack ("harder quiz", "shorter summary") | `regenerate` |
| check and fix the errors students reported | `fix-reports` |

When a skill says to read the slides PDF, read it with `read_file` (it reads PDFs), in page
ranges for long files, and keep a note of which page each fact is on.

## Rules that always apply

- Everything a student sees comes from the lecture's own slides; cite the page.
- Arabic lectures get Arabic material (فصحى); English lectures get English.
- Do not delete or overwrite anything staff made in the site (a pasted board, quiz or flashcards)
  unless the user asks.
- Before publishing a pack, run `tools/hub pack put <lectureId> <folder> --dry-run` (or the
  skill's check step) and fix every error it reports.
- End with a short report: what changed, and the lecture's address (`$HUB_URL/lectures/<id>`).
