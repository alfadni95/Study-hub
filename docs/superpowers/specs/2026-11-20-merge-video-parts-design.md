# Merge a lecture's video parts into one video — design (short)

Approved by the admin on 20 Nov 2026.

**Intent.** Some lecture recordings come in two (or more) parts. The admin uploads each part
separately; students should then see one continuous video (one progress bar, one resume
position) instead of two players stacked on the lecture page.

**Approaches.**
1. **Join the files on the server with ffmpeg after both are compressed (chosen).** One real
   video file; the player and everything built on it (resume, notes, `12:34` links) stay as
   they are.
2. Keep the parts and make the player switch between them as one timeline — no processing, but
   seeking across the boundary, the shared progress bar and the switch itself are complex and can
   stutter.

**Design.**
- Parts are uploaded as today (each one compressed). On the lecture's management page, when it has
  two or more ready videos, a **"Merge the videos into one"** button joins them **in the order
  shown** (the existing up/down arrows set the order).
- The merge runs as a background job (one heavy job at a time, like compression) with progress.
  The first part's video entry is kept and receives the merged file; students keep watching the
  first part while it runs.
- Same format (resolution, frame rate, audio): joined without re-encoding (seconds, no quality
  loss). Different format: re-encoded with the compression settings, scaled to the first part's
  size (minutes).
- On success the other parts and all old files are deleted; the duration becomes the total.
  On failure nothing is lost: the parts stay, and the reason is shown under the video.

**Decided by the admin.** A button, not automatic merging. Notes, positions and posts attached to
the later parts are **not** moved (the platform has no students yet); with the parts deleted, such
notes simply lose their moment.

**Left to the builder.** Job name, file layout, how formats are compared, how a part without audio
is handled in the re-encode path.
