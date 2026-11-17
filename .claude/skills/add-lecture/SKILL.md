---
name: add-lecture
description: Add a lecture to Study Hub from one or more files (PDF, PowerPoint, audio, video) and a course name, then generate and publish its study pack. Use when the user hands over lecture files and says which course they belong to.
---

# Add a lecture

Input: one or more files and the course they belong to. Optionally a title, lecture number and date.

`tools/hub` needs `HUB_URL` and `HUB_API_TOKEN` in the environment; if one is missing, stop and ask
the user to set them. Run commands from the repository root.

1. Find the course:

   ```bash
   tools/hub courses
   ```

   Match what the user said to a course **code** (first column). If nothing matches or two could
   match, ask the user — do not create a course unless they ask for one.

2. Decide the title. Use the user's title if given; otherwise take it from the first slide or the
   file name (without "Lecture 5", extensions or dates). The number follows on from the last
   lecture automatically unless the user gave one.

3. Create the lecture, marked as waiting for a pack:

   ```bash
   tools/hub lecture create <CODE> "<title>" --pack
   ```

   Add `--date YYYY-MM-DD` if the lecture date is known, `--number N` if the user gave a number.
   Note the `id:` it prints.

4. Upload every file (slides first, so they become the lecture's main document):

   ```bash
   tools/hub upload <lectureId> <file> [<file>...]
   ```

   Videos upload in resumable pieces and are compressed afterwards in the background; you do not
   need to wait for that.

5. Wait until PowerPoint files have been converted:

   ```bash
   tools/hub wait <lectureId>
   ```

   If it reports that conversion failed, tell the user (the original is still downloadable) and
   stop, unless another document of the lecture is ready.

6. Generate and publish the study pack: follow **steps 2–6 of the `process-pending` skill**
   (`.claude/skills/process-pending/SKILL.md`) for this lecture, including all of its generation
   rules. If the lecture has no PDF or PowerPoint at all (only audio or video), there is nothing to
   generate from: run `tools/hub lecture set <lectureId> --no-pack` and say so.

7. Report: the course and lecture number, what was uploaded, how many questions and cards were
   published, and the lecture's address (`$HUB_URL/lectures/<lectureId>`).
