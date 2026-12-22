import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DeadlineItem } from "@/components/DeadlineItem";
import { DocumentCard, type DocumentItem } from "@/components/DocumentCard";
import { Icon } from "@/components/Icon";
import { MathText } from "@/components/Math";
import { Signal } from "@/components/Signal";
import { toggleMyCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { shortTitle } from "@/lib/lectureTitle";
import { listAssignments } from "@/lib/services/assignments";
import { canManage, listCourseFiles, listLectures } from "@/lib/services/content";
import { courseChannels } from "@/lib/services/courseCards";
import { unreadCounts } from "@/lib/services/discussion";
import { packCounts } from "@/lib/services/packs";
import { lectureWatched } from "@/lib/services/study";

/** What a lecture can hold, in the order it is listed. */
const KINDS = ["VIDEO", "AUDIO", "DOCUMENT", "LINK"] as const;

export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const course = await db.course.findUnique({
    where: { id },
    include: { members: { where: { userId: user.id } }, instructors: { include: { user: { select: { name: true } } } } },
  });
  if (!course) notFound();
  const t = await getTranslations();
  const lectures = await listLectures(id, user);
  const staff = await canManage(user, id);
  const published = lectures.filter((l) => l.published);
  const done = published.filter((l) => l.done.length > 0).length;
  const next = published.find((l) => l.done.length === 0);
  const mine = course.members.length > 0;
  const mineLabel = mine ? t("course.inMyCourses") : t("course.addToMyCourses");
  const channel = (await courseChannels())[id];
  const counts = await packCounts(lectures.map((l) => l.id));
  const assignments = await listAssignments(user, { courseId: id });
  const now = new Date();
  const watched = await lectureWatched(user, lectures.map((l) => l.id));
  const unread = await unreadCounts(user, lectures.map((l) => l.id));
  // Course files: documents open in the slide viewer (the student's page is remembered), links open in a new tab.
  const files = await listCourseFiles(id);
  const fileUrl = (fileId: string | null, download = false) => (fileId ? `/api/files/${fileId}${download ? "?download=1" : ""}` : null);
  const fileDocuments = files.filter((f) => f.kind === "DOCUMENT");
  const positions = await db.documentPosition.findMany({ where: { userId: user.id, resourceId: { in: fileDocuments.map((f) => f.id) } } });
  const documents: DocumentItem[] = fileDocuments.map((f) => ({
    id: f.id,
    label: f.label,
    status: f.status,
    pdfUrl: fileUrl(f.pdfFileId),
    originalUrl: fileUrl(f.fileId, true),
    initialPage: positions.find((p) => p.resourceId === f.id)?.page ?? 1,
    notes: false,
    fileId: f.pdfFileId,
    size: f.pdfFile ? Number(f.pdfFile.size) : null,
  }));
  const offline = { userId: user.id, lectureId: null, courseId: course.id, lectureTitle: t("course.files"), courseCode: course.code };
  const links = files.filter((f) => f.kind === "LINK");
  return (
    <div data-wide className="space-y-9">
      <section className="field" data-ch={channel}>
        <div className="space-y-1.5 p-5 pb-0">
          <div className="-mt-2 flex items-center gap-1">
            <Link href="/courses" aria-label={t("common.back")} className="btn btn-ghost -ms-3 px-3">
              <Icon name="chevron" className="size-5 rotate-180" flip />
            </Link>
            <span className="min-w-0 flex-1">
              <bdi className="font-semibold">{course.code}</bdi>
              {published.length > 0 && <> · {t("course.progress", { done, total: published.length })}</>}
            </span>
            {staff && <Link href={`/manage/courses/${course.id}`} className="btn btn-ghost px-3">{t("common.edit")}</Link>}
            <form action={toggleMyCourse}>
              <input type="hidden" name="courseId" value={course.id} />
              <button type="submit" aria-pressed={mine} aria-label={mineLabel} title={mineLabel} className={`btn size-11 border-2 p-0 ${mine ? "btn-primary" : ""}`}>
                <Icon name={mine ? "check" : "plus"} />
              </button>
            </form>
          </div>
          <h1 className="font-title text-[1.75rem] leading-tight font-bold text-balance lg:text-[2.5rem]"><bdi>{course.title}</bdi></h1>
          {course.instructors.length > 0 && <p className="text-sm"><bdi>{course.instructors.map((i) => i.user.name).join("، ")}</bdi></p>}
          {course.description && <MathText text={course.description} className="block max-w-prose text-sm" />}
        </div>
        {published.length > 0 && <Signal channel={channel} lectures={published.map((l) => ({ id: l.id, number: l.number, title: l.title, done: l.done.length > 0 }))} links className="mx-7 my-9 h-28 lg:mx-9 lg:h-40" />}
        <div className="flex flex-wrap gap-3 p-5 pt-0 empty:hidden">
          {next && <Link href={`/lectures/${next.id}`} className="btn btn-primary grow lg:grow-0">{t("course.startLecture", { n: next.number })}</Link>}
          {lectures.some((l) => l.packStatus === "READY" || l.packStatus === "PENDING") && (
            <Link href={`/courses/${course.id}/revision`} className="btn grow lg:grow-0" data-revision>{t("revision.open")}</Link>
          )}
        </div>
      </section>

      {/* grid-cols-1: without it a line that cannot wrap (a file name) makes the column wider than a phone. */}
      <div className={`grid grid-cols-1 gap-9 lg:gap-10 ${assignments.length + files.length > 0 ? "xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : ""}`}>
        <section className="space-y-3">
          <h2 className="h2">{t("course.lectures")}</h2>
          {lectures.length === 0 && <p className="muted">{t("course.noLectures")}</p>}
          {lectures.length > 0 && (
            <ul className="rows">
              {lectures.map((lecture) => {
                const isDone = lecture.done.length > 0;
                const pack = counts[lecture.id];
                const contents = [
                  ...KINDS.filter((kind) => lecture.resources.some((r) => r.kind === kind)).map((kind) => t(`course.kinds.${kind}`)),
                  ...(pack?.quiz ? [t("course.questions", { n: pack.quiz })] : []),
                  ...(pack?.flashcards ? [t("course.cards", { n: pack.flashcards })] : []),
                ];
                return (
                  <li key={lecture.id}>
                    <Link href={`/lectures/${lecture.id}`} className="group flex min-h-16 items-center gap-3.5 py-3.5">
                      <span className={`flex h-12 w-11 shrink-0 items-center justify-center rounded-xl font-title text-xl font-bold ${isDone ? "bg-ch text-[#17162b]" : "bg-soft"}`} data-ch={isDone ? channel : undefined}>{lecture.number}</span>
                      <span className="min-w-0 flex-1 space-y-0.5">
                        <span className="block leading-snug font-medium underline-offset-4 group-hover:underline" data-lecture-title><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></span>
                        {contents.length > 0 && (
                          <span className="muted block">
                            {contents.join(" · ")}
                            {lecture.packStatus === "READY" && <span className="text-warn" title={t("pack.statusReady")}> ✦</span>}
                          </span>
                        )}
                        {watched[lecture.id] !== undefined && (
                          <span className="mt-1.5 block h-1 max-w-48 overflow-hidden rounded-full bg-line" data-watched={Math.round(watched[lecture.id] * 100)}>
                            <span className="block h-full bg-fg" style={{ width: `${watched[lecture.id] * 100}%` }} />
                          </span>
                        )}
                      </span>
                      {unread[lecture.id] > 0 && (
                        <span className="badge gap-1 bg-accent text-accent-fg" data-unread={unread[lecture.id]} title={t("discussion.unread", { n: unread[lecture.id] })}>
                          <Icon name="chat" className="size-3.5" /> {unread[lecture.id]}
                        </span>
                      )}
                      {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                      {isDone ? <><Icon name="check" /><span className="sr-only">{t("common.done")}</span></> : lecture.id === next?.id && <span className="text-sm font-semibold">{t("course.next")}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <a href={`/api/notes/export?courseId=${course.id}`} className="btn btn-ghost -ms-4">
            <Icon name="download" className="size-4" />
            {t("notes.exportCourse")}
          </a>
        </section>

        <div className="space-y-9 empty:hidden">
          {assignments.length > 0 && (
            <section className="space-y-3">
              <h2 className="h2">{t("course.assignments")}</h2>
              <ul className="rows">
                {assignments.map((assignment) => (
                  <DeadlineItem key={assignment.id} assignment={assignment} now={now} editable={staff} tag={false} />
                ))}
              </ul>
            </section>
          )}

          {files.length > 0 && (
            <section id="files" className="space-y-3">
              <h2 className="h2">{t("course.files")}</h2>
              {documents.some((d) => d.status === "PROCESSING") && <AutoRefresh seconds={4} />}
              {documents.map((item) => (
                <DocumentCard key={item.id} item={item} defaultOpen={false} offline={offline} />
              ))}
              {links.length > 0 && (
                <ul className="rows">
                  {links.map((link) => (
                    <li key={link.id}>
                      <a href={link.url ?? "#"} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3">
                        <Icon name="link" className="size-5 text-muted" />
                        <span className="min-w-0 flex-1 truncate"><bdi>{link.label}</bdi></span>
                        <Icon name="external" className="size-4 text-muted" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
