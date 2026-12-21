# Platform redesign — design

Approved by the admin on 2026-12-21 («نعم اعتمد التصميم الكامل وابدأ بالمرحلة الأولى») after trying a
clickable prototype filled with the real lectures.

## Intent

Students open the site mostly on phones, between lectures. The current look is tidy but works
against them: lecture titles are cut from the front («dern Control…»), the lecture page is one
scroll of 11 sections (about 7 phone screens), half of a laptop screen is empty, and all courses look
the same. The redesign fixes those four things and gives the site a look of its own.

## The idea

An oscilloscope: every course is a **channel** with its own colour and its own signal. The signal is
also the progress display: each published lecture owns the stretch of line leading to its point, and
the stretch turns solid when the student marks the lecture done.

## Goals

- **Channels:** six colours and six signals, given to courses in the order they were created, so adding,
  renaming or reordering a course never changes another course's colour. No setting to fill in.
- **Home:** one large «أكمل من حيث توقفت» field, then the next seven days with their deadlines, then my
  courses, then new lectures.
- **Course page:** the signal large, with a numbered point per lecture; then lectures with their
  **full** titles (never cut) and what each contains.
- **Lecture page:** four tabs, «الشرائح · الشرح · التدريب · النقاش». On wide screens the slides stay
  beside the other tabs.
- **Assignments:** grouped as overdue, this week, later; done ones apart.
- **Wide screens:** a side rail with the sections and my courses; pages use the width.
- **Phone navigation:** four tabs for students (home, courses, assignments, account), plus manage for staff.

## Non-goals

- No change to content, study packs, progress, the database, the admin API or `tools/hub`.
- Manage and admin pages get the new look, not a new arrangement.

## Anti-goals

- A link that used to work and no longer does: `/lectures/<id>#quiz`, `#slides`, `#watch`… keep opening
  the right place, tabs or not.
- Colour as the only signal: progress and status are always written in words too.
- Decoration that slows phones: no image files, no canvas, no animation when the device asks for less.

## Approaches

1. **Structure and look together (chosen).** Fixes all four problems. Three phases, each reviewed.
2. **Colours and fonts only.** Quicker, but the lecture page stays long and laptops half empty.

## Look

- Ground white / `#13121d`; ink `#17162b` / `#f1f0f6`. Buttons and selected states are ink; colour belongs
  to courses only, so a colour always means a course.
- Channels, always with ink text on them, in both themes: `#ffc933`, `#4accea`, `#ff8fc4`, `#5fd894`,
  `#ff9f5a`, `#b9a5ff`.
- Titles in Alexandria (600, 700); text stays IBM Plex Sans Arabic. Both self-hosted.

## Phases (each stops for review; nothing reaches students until the admin agrees to merge)

1. Look, navigation, Home, Courses, Course page, Assignments.
2. Lecture page.
3. Remaining pages (account, search, notifications, revision, downloads, login, manage, admin).

## Decided by the builder

- The language switch leaves the phone header: it is in the account page, and in the rail on wide screens.
  Log out moves to the account page (it sat next to search, one slip away).
- «Lecture 6:» at the start of a title is not repeated where the number is already shown; the stored
  title does not change.
- On Home at most two overdue items, so old ones never push out what is due next; a line says how
  many more there are.
- Courses with more than eight lectures show plain points on the signal instead of numbers.
