import type { SlideNotes, Translation } from "./pack";
import type { User } from "@/generated/prisma/client";
import { db } from "./db";
import { shortTitle } from "./lectureTitle";
import { canManageCourse } from "./permissions";

// Search (SPEC §7.7) over lecture titles, objectives and summaries, the user's own notes, and the
// discussion. One SQLite FTS5 table, created at run time (a Prisma migration would see the FTS
// shadow tables as drift) and kept up to date by the services that change those things.

type Actor = Pick<User, "id" | "role">;
type Kind = "lecture" | "note" | "post";
/** Something found, and the lecture it is in: `title` leaves out «Lecture 6:», as `number` says it. */
export type Hit = { refId: string; lectureId: string; courseId: string; code: string; number: number; title: string; snippet: string };

const TABLE = "search_index";
const PER_GROUP = 20;

/** Lower-case, no tashkeel or tatweel, one form of alef, ta marbuta → ha, alef maqsura → ya. */
export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي");
}

let table: Promise<unknown> | null = null;
const ensureTable = () =>
  (table ??= db
    .$executeRawUnsafe(
      `CREATE VIRTUAL TABLE IF NOT EXISTS ${TABLE} USING fts5(kind UNINDEXED, refId UNINDEXED, lectureId UNINDEXED, userId UNINDEXED, body, tokenize='unicode61 remove_diacritics 2')`,
    )
    .catch((error) => {
      table = null;
      throw error;
    }));

/** Creates the table if needed and fills it from the database when it is empty (called at start). */
export async function ensureSearchIndex(): Promise<void> {
  await ensureTable();
  const [{ count }] = await db.$queryRawUnsafe<{ count: bigint }[]>(`SELECT count(*) AS count FROM ${TABLE}`);
  if (Number(count) === 0) await rebuild();
}

async function rebuild(): Promise<void> {
  for (const { id } of await db.lecture.findMany({ select: { id: true } })) await indexLecture(id);
  for (const { id } of await db.note.findMany({ select: { id: true } })) await indexNote(id);
  for (const { id } of await db.post.findMany({ select: { id: true } })) await indexPost(id);
}

async function put(kind: Kind, refId: string, lectureId: string, userId: string | null, body: string): Promise<void> {
  await removeFromIndex(kind, refId); // also creates the table on first use
  await db.$executeRawUnsafe(`INSERT INTO ${TABLE} (kind, refId, lectureId, userId, body) VALUES (?, ?, ?, ?, ?)`, kind, refId, lectureId, userId ?? "", normalizeArabic(body));
}

export async function removeFromIndex(kind: Kind, refId: string): Promise<void> {
  await ensureTable();
  await db.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE kind = ? AND refId = ?`, kind, refId);
}

/** Everything that belonged to lectures that were deleted (their notes and posts went with them). */
export async function removeLecturesFromIndex(lectureIds: string[]): Promise<void> {
  await ensureTable();
  for (const lectureId of lectureIds) await db.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE lectureId = ?`, lectureId);
}

/**
 * Title, objectives, summary, general summary and slide notes of a lecture, in both languages when the pack has a
 * translation (removed when the lecture no longer exists).
 */
export async function indexLecture(lectureId: string): Promise<void> {
  const lecture = await db.lecture.findUnique({
    where: { id: lectureId },
    include: { pack: { select: { objectives: true, summary: true, generalSummary: true, translation: true, slideNotes: true } } },
  });
  if (!lecture) return removeFromIndex("lecture", lectureId);
  const pack = lecture.pack;
  const objectives = pack?.objectives ? (JSON.parse(pack.objectives) as string[]).join("\n") : "";
  const translation = pack?.translation ? (JSON.parse(pack.translation) as Translation) : null;
  const other = translation ? [translation.objectives.join("\n"), translation.summary, translation.generalSummary ?? ""] : [];
  const slides = pack?.slideNotes ? (JSON.parse(pack.slideNotes) as SlideNotes).slides.map((s) => [s.title, s.translation ?? "", s.explanation].join("\n")) : [];
  await put("lecture", lecture.id, lecture.id, null, [lecture.title, objectives, pack?.summary ?? "", pack?.generalSummary ?? "", ...other, ...slides].join("\n"));
}

export async function indexNote(noteId: string): Promise<void> {
  const note = await db.note.findUnique({ where: { id: noteId } });
  if (!note) return removeFromIndex("note", noteId);
  await put("note", note.id, note.lectureId, note.userId, note.text);
}

export async function indexPost(postId: string): Promise<void> {
  const post = await db.post.findUnique({ where: { id: postId } });
  if (!post) return removeFromIndex("post", postId);
  await put("post", post.id, post.lectureId, null, post.text);
}

/** Words only, each quoted (so FTS syntax in the box is just text) and matched as a prefix. */
function matchQuery(query: string): string | null {
  const words = normalizeArabic(query).match(/[\p{L}\p{N}_]+/gu) ?? [];
  return words.length ? words.slice(0, 10).map((word) => `"${word}"*`).join(" ") : null;
}

const excerpt = (text: string) => (text.length > 160 ? `${text.slice(0, 157)}…` : text);

export async function search(user: Actor, query: string): Promise<{ lectures: Hit[]; notes: Hit[]; posts: Hit[] }> {
  const result = { lectures: [] as Hit[], notes: [] as Hit[], posts: [] as Hit[] };
  const match = matchQuery(query);
  if (!match) return result;
  await ensureSearchIndex();
  const rows = await db.$queryRawUnsafe<{ kind: Kind; refId: string; lectureId: string }[]>(
    `SELECT kind, refId, lectureId FROM ${TABLE} WHERE ${TABLE} MATCH ? AND (kind <> 'note' OR userId = ?) ORDER BY rank LIMIT 300`,
    match,
    user.id,
  );
  if (rows.length === 0) return result;

  // What this user may see: published lectures, or any lecture of a course they manage.
  const lectures = await db.lecture.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.lectureId))] } },
    select: { id: true, number: true, title: true, published: true, courseId: true, course: { select: { code: true, instructors: { select: { userId: true } } } } },
  });
  const visible = new Map(
    lectures
      .filter((l) => l.published || canManageCourse(user, { instructorIds: l.course.instructors.map((i) => i.userId) }))
      .map((l) => [l.id, l]),
  );
  const hit = (row: { refId: string; lectureId: string }, text = ""): Hit => {
    const l = visible.get(row.lectureId)!;
    return { refId: row.refId, lectureId: l.id, courseId: l.courseId, code: l.course.code, number: l.number, title: shortTitle(l.title, l.number), snippet: excerpt(text) };
  };

  const ids = (kind: Kind) => rows.filter((r) => r.kind === kind && visible.has(r.lectureId)).slice(0, PER_GROUP);
  for (const row of ids("lecture")) result.lectures.push(hit(row));
  const noteRows = ids("note");
  const noteText = new Map((await db.note.findMany({ where: { id: { in: noteRows.map((r) => r.refId) }, userId: user.id } })).map((n) => [n.id, n.text]));
  for (const row of noteRows) if (noteText.has(row.refId)) result.notes.push(hit(row, noteText.get(row.refId)));
  const postRows = ids("post");
  const postText = new Map((await db.post.findMany({ where: { id: { in: postRows.map((r) => r.refId) } } })).map((p) => [p.id, p.text]));
  for (const row of postRows) if (postText.has(row.refId)) result.posts.push(hit(row, postText.get(row.refId)));
  return result;
}
