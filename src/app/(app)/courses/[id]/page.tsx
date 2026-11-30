import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DeadlineItem } from "@/components/DeadlineItem";
import { DocumentCard, type DocumentItem } from "@/components/DocumentCard";
import { Icon } from "@/components/Icon";
import { MathText } from "@/components/Math";
import { PageTitle } from "@/components/PageTitle";
import { ProgressRing } from "@/components/ProgressRing";
import { toggleMyCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listAssignments } from "@/lib/services/assignments";
import { canManage, listCourseFiles, listLectures } from "@/lib/services/content";
import { unreadCounts } from "@/lib/services/discussion";
import { lectureWatched } from "@/lib/services/study";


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
  const mine = course.members.length > 0;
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
    <>
      <PageTitle
        back="/courses"
        actions={staff && <Link href={`/manage/courses/${course.id}`} className="btn btn-ghost px-3">{t("common.edit")}</Link>}
      >
        {course.title}
      </PageTitle>

      <section className="card flex items-center gap-4">
        <ProgressRing done={done} total={published.length} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="badge" dir="ltr">{course.code}</span>
            <span className="muted">{t("course.progress", { done, total: published.length })}</span>
          </div>
          {course.instructors.length > 0 && (
            <p className="muted" dir="auto">{course.instructors.map((i) => i.user.name).join("، ")}</p>
          )}
          {course.description && <MathText text={course.description} className="block text-sm" />}
        </div>
        <form action={toggleMyCourse}>
          <input type="hidden" name="courseId" value={course.id} />
          <button
            type="submit"
            aria-pressed={mine}
            aria-label={mine ? t("course.inMyCourses") : t("course.addToMyCourses")}
            title={mine ? t("course.inMyCourses") : t("course.addToMyCourses")}
            className={`chip min-h-11 ${mine ? "chip-on" : ""}`}
          >
            <Icon name={mine ? "check" : "plus"} className="size-4" />
          </button>
        </form>
      </section>

      {lectures.some((l) => l.packStatus === "READY" || l.packStatus === "PENDING") && (
        <Link href={`/courses/${course.id}/revision`} className="btn btn-primary w-full" data-revision>
          <Icon name="book" className="size-5" /> {t("revision.open")}
        </Link>
      )}

      <section className="space-y-2">
        <h2 className="h2">{t("course.lectures")}</h2>
        {lectures.length === 0 && <p className="card muted">{t("course.noLectures")}</p>}
        {lectures.length > 0 && (
          <ul className="card divide-y divide-line p-0">
            {lectures.map((lecture) => (
              // Same look as "New this week" on Home, plus done, unread and watched markers.
              <li key={lecture.id} className="relative">
                <Link href={`/lectures/${lecture.id}`} className="flex min-h-14 items-center gap-3 px-4">
                  <span className="badge shrink-0" dir="ltr">{course.code}</span>
                  <span className="min-w-0 flex-1 truncate" dir="auto">
                    {t("course.lectureN", { n: lecture.number })} · {lecture.title}
                  </span>
                  {lecture.packStatus === "READY" && <span className="text-warn" title={t("pack.statusReady")} data-pack>✦</span>}
                  {unread[lecture.id] > 0 && (
                    <span className="badge bg-accent text-accent-fg" data-unread={unread[lecture.id]} title={t("discussion.unread", { n: unread[lecture.id] })}>
                      <Icon name="chat" className="size-3.5" /> {unread[lecture.id]}
                    </span>
                  )}
                  {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                  {lecture.done.length > 0 && <Icon name="check" className="size-4 text-ok" />}
                  <Icon name="chevron" flip className="size-4 text-muted" />
                </Link>
                {watched[lecture.id] !== undefined && (
                  <span className="absolute inset-x-4 bottom-1 block h-1 overflow-hidden rounded-full bg-line" data-watched={Math.round(watched[lecture.id] * 100)}>
                    <span className="block h-full bg-accent" style={{ width: `${watched[lecture.id] * 100}%` }} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {files.length > 0 && (
        <section id="files" className="space-y-2">
          <h2 className="h2">{t("course.files")}</h2>
          {documents.some((d) => d.status === "PROCESSING") && <AutoRefresh seconds={4} />}
          {documents.map((item) => (
            <DocumentCard key={item.id} item={item} defaultOpen={false} offline={offline} />
          ))}
          {links.length > 0 && (
            <ul className="card divide-y divide-line p-0">
              {links.map((link) => (
                <li key={link.id}>
                  <a href={link.url ?? "#"} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 px-4">
                    <Icon name="link" className="size-5 text-muted" />
                    <span className="min-w-0 flex-1 truncate" dir="auto">{link.label}</span>
                    <Icon name="external" className="size-4 text-muted" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <a href={`/api/notes/export?courseId=${course.id}`} className="btn btn-ghost w-full">
        <Icon name="download" className="size-4" />
        {t("notes.exportCourse")}
      </a>

      {assignments.length > 0 && (
        <section className="space-y-2">
          <h2 className="h2">{t("course.assignments")}</h2>
          <ul className="card divide-y divide-line p-0">
            {assignments.map((assignment) => (
              <DeadlineItem key={assignment.id} assignment={assignment} now={now} editable={staff} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
