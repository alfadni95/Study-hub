import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CourseTag } from "@/components/CourseTag";
import { PageTitle } from "@/components/PageTitle";
import { RevisionPlayer } from "@/components/pack/RevisionPlayer";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { shortTitle } from "@/lib/lectureTitle";
import { listLectures } from "@/lib/services/content";
import { courseChannels } from "@/lib/services/courseCards";
import { packCounts, revisionItems } from "@/lib/services/packs";

/** Revision mode: pick lectures, then one mixed session of their questions and due cards. */
export default async function RevisionPage({ params, searchParams }: PageProps<"/courses/[id]/revision">) {
  const { id } = await params;
  const user = await requireUser();
  const course = await db.course.findUnique({ where: { id } });
  if (!course) notFound();
  const t = await getTranslations();
  const channel = (await courseChannels())[id];
  const tag = <CourseTag courseId={id} code={course.code} />;
  const raw = (await searchParams).l;
  const chosen = (Array.isArray(raw) ? raw.join(",") : raw ?? "").split(",").filter(Boolean);

  if (chosen.length > 0) {
    const items = await revisionItems(user, id, chosen);
    return (
      <div className="space-y-5" data-ch={channel}>
        <PageTitle back={`/courses/${id}/revision`} actions={tag}>{t("revision.title")}</PageTitle>
        <RevisionPlayer items={items} courseId={id} />
      </div>
    );
  }
  const lectures = (await listLectures(id, user)).filter((l) => l.published);
  const counts = await packCounts(lectures.map((l) => l.id));
  const choosable = lectures.filter((l) => counts[l.id]);
  return (
    <div className="space-y-5" data-ch={channel}>
      <PageTitle back={`/courses/${id}`} actions={tag}>{t("revision.title")}</PageTitle>
      {choosable.length === 0 ? (
        <p className="muted py-4">{t("revision.nothing")}</p>
      ) : (
        <form action={`/courses/${id}/revision`} className="space-y-5">
          <p className="muted">{t("revision.intro")}</p>
          <ul className="rows">
            {choosable.map((lecture) => {
              const { quiz, flashcards } = counts[lecture.id];
              const contents = [...(quiz ? [t("course.questions", { n: quiz })] : []), ...(flashcards ? [t("course.cards", { n: flashcards })] : [])];
              return (
                <li key={lecture.id}>
                  <label className="flex min-h-16 cursor-pointer items-center gap-3.5 py-3">
                    <span className="flex h-12 w-11 shrink-0 items-center justify-center rounded-xl bg-soft font-title text-xl font-bold">{lecture.number}</span>
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block leading-snug font-medium" data-lecture-title><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></span>
                      {contents.length > 0 && <span className="muted block">{contents.join(" · ")}</span>}
                    </span>
                    <input type="checkbox" name="l" value={lecture.id} defaultChecked className="size-6 shrink-0" />
                  </label>
                </li>
              );
            })}
          </ul>
          <button type="submit" className="btn btn-primary w-full lg:w-auto" data-start>{t("revision.start")}</button>
        </form>
      )}
    </div>
  );
}
