import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/PageTitle";
import { RevisionPlayer } from "@/components/pack/RevisionPlayer";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { listLectures } from "@/lib/services/content";
import { revisionItems } from "@/lib/services/packs";

/** Revision mode: pick lectures, then one mixed session of their questions and due cards. */
export default async function RevisionPage({ params, searchParams }: PageProps<"/courses/[id]/revision">) {
  const { id } = await params;
  const user = await requireUser();
  const course = await db.course.findUnique({ where: { id } });
  if (!course) notFound();
  const t = await getTranslations("revision");
  const lectures = (await listLectures(id, user)).filter((l) => l.published);
  const withPack = await db.studyPack.findMany({ where: { lectureId: { in: lectures.map((l) => l.id) } }, select: { lectureId: true } });
  const choosable = lectures.filter((l) => withPack.some((p) => p.lectureId === l.id));
  const raw = (await searchParams).l;
  const chosen = (Array.isArray(raw) ? raw.join(",") : raw ?? "").split(",").filter(Boolean);

  if (chosen.length > 0) {
    const items = await revisionItems(user, id, chosen);
    return (
      <>
        <PageTitle back={`/courses/${id}/revision`}>{t("title")}</PageTitle>
        <RevisionPlayer items={items} courseId={id} />
      </>
    );
  }
  return (
    <>
      <PageTitle back={`/courses/${id}`}>{t("title")}</PageTitle>
      <p className="muted">{t("intro")}</p>
      {choosable.length === 0 ? (
        <p className="card muted">{t("nothing")}</p>
      ) : (
        <form action={`/courses/${id}/revision`} className="space-y-3">
          <ul className="card divide-y divide-line p-0">
            {choosable.map((lecture) => (
              <li key={lecture.id}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4">
                  <input type="checkbox" name="l" value={lecture.id} defaultChecked className="size-5" />
                  <span className="min-w-0 flex-1 truncate" dir="auto">{lecture.number}. {lecture.title}</span>
                </label>
              </li>
            ))}
          </ul>
          <button type="submit" className="btn btn-primary w-full" data-start>{t("start")}</button>
        </form>
      )}
    </>
  );
}
