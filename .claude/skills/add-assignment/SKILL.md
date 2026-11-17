---
name: add-assignment
description: Create a Study Hub assignment from a plain sentence such as "DSP homework 3, due Thursday 23:59, file attached". Use when the user mentions a new homework, lab report, project or deadline to add.
---

# Add an assignment

The site only shows the assignment and its deadline; students submit through the university's system.

`tools/hub` needs `HUB_URL` and `HUB_API_TOKEN`. Run commands from the repository root.

1. Work out from the user's sentence:
   - **Course** — match to a course code from `tools/hub courses`. Ask if unclear.
   - **Title** — as the user would say it ("Homework 3", "Lab report 2").
   - **Due date and time, in Riyadh time.** Resolve words like "Thursday" or "next week" against
     today's date (run `TZ=Asia/Riyadh date` to be sure of today). "Thursday" means the coming
     Thursday. If no time is given use 23:59. If the result is in the past, or the day is
     ambiguous, ask before creating anything.
   - Optional: a description, a "submit here" link, attached file(s), a related lecture.

2. Create it:

   ```bash
   tools/hub assignment create <CODE> "<title>" "YYYY-MM-DD HH:MM"
   ```

   Options: `--desc "<text>"`, `--url <submit link>`, `--file <path>` (repeatable; PDF, PowerPoint
   or image), `--lecture <lectureId>` (find ids with `tools/hub lectures <CODE>`), `--draft` to
   keep it hidden.

3. Confirm back to the user in one line with the course, title and the due date written out in
   full with the weekday (for example "DSP — Homework 3, due Thursday 26 November 2026 at 23:59
   Riyadh time"), so a wrong date is noticed immediately. To correct something:
   `tools/hub assignment set <assignmentId> --due "YYYY-MM-DD HH:MM"` (also `--title`, `--desc`, `--url`).
