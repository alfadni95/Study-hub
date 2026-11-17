import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { DeadlineItem } from "@/components/DeadlineItem";
import { Icon } from "@/components/Icon";
import { MathText } from "@/components/Math";
import { PageTitle } from "@/components/PageTitle";
import { ProgressRing } from "@/components/ProgressRing";
import { toggleMyCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { listAssignments } from "@/lib/services/assignments";
import { canManage, listLectures } from "@/lib/services/content";
import { unreadCounts } from "@/lib/services/discussion";
import { lectureWatched } from "@/lib/services/study";

const KIND_ICON: Record<string, string> = { DOCUMENT: "doc", AUDIO: "audio", LINK: "link", VIDEO: "video" };

export default async function CoursePage({ params }: PageProps<"/courses/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const course = await db.course.findUnique({
    where: { id },
    include: { members: { where: { userId: user.id } }, instructors: { include: { user: { select: { name: true } } } } },
  });
  if (!course) notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const lectures = await listLectures(id, user);
  const staff = await canManage(user, id);
  const published = lectures.filter((l) => l.published);
  const done = published.filter((l) => l.done.length > 0).length;
  const mine = course.members.length > 0;
  const assignments = await listAssignments(user, { courseId: id });
  const now = new Date();
  const watched = await lectureWatched(user, lectures.map((l) => l.id));
  const unread = await unreadCounts(user, lectures.map((l) => l.id));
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
            {lectures.map((lecture) => {
              const kinds = [...new Set(lecture.resources.map((r) => r.kind))];
              return (
                <li key={lecture.id}>
                  <Link href={`/lectures/${lecture.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2">
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm ${
                        lecture.done.length ? "bg-accent text-accent-fg" : "bg-accent-soft text-accent"
                      }`}
                    >
                      {lecture.done.length ? <Icon name="check" className="size-4" /> : lecture.number}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium" dir="auto">{lecture.title}</span>
                      {watched[lecture.id] !== undefined && (
                        <span className="my-1 block h-1.5 overflow-hidden rounded-full bg-line" data-watched={Math.round(watched[lecture.id] * 100)}>
                          <span className="block h-full bg-accent" style={{ width: `${watched[lecture.id] * 100}%` }} />
                        </span>
                      )}
                      <span className="muted flex items-center gap-2">
                        {lecture.date && <span>{formatDate(lecture.date, locale)}</span>}
                        {kinds.map((kind) => (
                          <Icon key={kind} name={KIND_ICON[kind]} className="size-4" />
                        ))}
                        {lecture.packStatus === "READY" && <span className="text-warn" title={t("pack.statusReady")} data-pack>✦</span>}
                      </span>
                    </span>
                    {unread[lecture.id] > 0 && (
                      <span className="badge bg-accent text-accent-fg" data-unread={unread[lecture.id]} title={t("discussion.unread", { n: unread[lecture.id] })}>
                        <Icon name="chat" className="size-3.5" /> {unread[lecture.id]}
                      </span>
                    )}
                    {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
                    <Icon name="chevron" flip className="size-4 text-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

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
