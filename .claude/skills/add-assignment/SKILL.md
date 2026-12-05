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
   - **The lecture it belongs to** — find the id with `tools/hub lectures <CODE>`. Always link it:
     the homework then shows at the bottom of that lecture's page. Ask if unclear.
   - Optional: a description, a "submit here" link, attached file(s).

2. **The problem pages.** Students see a PDF attachment in the slide viewer on the lecture page, so
   attach the problems themselves, not just their numbers:
   - Find them in the lecture's PDF (`tools/hub pdf <lectureId> -o lecture.pdf`) or the course
     reference the user gave (`tools/hub files <CODE>` lists what the course has; ask the user for
     the file if it is not on this machine). `pdftotext -layout -f <p> -l <p> <file> -` shows a
     page's text, to find where the problems are.
   - Cut those pages into one PDF named after the homework:

     ```bash
     qpdf <source.pdf> --pages . <from>-<to> -- "HW3 problems.pdf"
     ```

     (several ranges: `--pages . 12-13,27 --`). Check the result with `pdfinfo` (page count) and
     `pdftotext` before attaching. Only the pages with the asked problems.
   - Description: one line pointing at them, e.g. "Problems 2.1–2.4 (reference pp. 112–113)".
   - If the problems cannot be found, create the homework without pages and tell the user.

3. Create it:

   ```bash
   tools/hub assignment create <CODE> "<title>" "YYYY-MM-DD HH:MM" --lecture <lectureId> --file "HW3 problems.pdf"
   ```

   Other options: `--desc "<text>"`, `--url <submit link>`, more `--file <path>` (PDF, PowerPoint
   or image; only PDFs show in the viewer, the rest are downloads), `--draft` to keep it hidden.
   For a homework that already exists: `tools/hub assignment set <assignmentId> --lecture <lectureId>
   --file "HW3 problems.pdf"`.

4. Confirm back to the user in one line with the course, title and the due date written out in
   full with the weekday (for example "DSP — Homework 3, due Thursday 26 November 2026 at 23:59
   Riyadh time"), so a wrong date is noticed immediately. To correct something:
   `tools/hub assignment set <assignmentId> --due "YYYY-MM-DD HH:MM"` (also `--title`, `--desc`, `--url`).
