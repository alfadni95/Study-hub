import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CourseTag } from "@/components/CourseTag";
import { Icon } from "@/components/Icon";
import { MathText } from "@/components/Math";
import { PageTitle } from "@/components/PageTitle";
import { requireUser } from "@/lib/auth";
import { type Hit, search } from "@/lib/search";

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const user = await requireUser();
  const t = await getTranslations("search");
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw ?? "").slice(0, 200);
  const results = q.trim() ? await search(user, q) : null;
  const groups: { key: string; title: string; hits: Hit[]; anchor: string }[] = results
    ? [
        { key: "lectures", title: t("lectures"), hits: results.lectures, anchor: "" },
        { key: "notes", title: t("notes"), hits: results.notes, anchor: "#notes" },
        { key: "posts", title: t("posts"), hits: results.posts, anchor: "#discussion" },
      ].filter((group) => group.hits.length > 0)
    : [];
  return (
    <>
      <PageTitle back="/">{t("title")}</PageTitle>
      <form action="/search" role="search" className="flex gap-2">
        {/* The box is around the input: with dir="auto" the input itself turns round while typing in the other language. */}
        <label className="input flex min-h-12 min-w-0 flex-1 cursor-text items-center gap-2.5">
          <Icon name="search" className="size-5 text-muted" />
          <input name="q" type="search" defaultValue={q} dir="auto" autoFocus placeholder={t("placeholder")} aria-label={t("title")} className="min-h-11 w-full min-w-0 bg-transparent placeholder:text-muted" />
        </label>
        <button type="submit" className="btn btn-primary min-h-12">{t("go")}</button>
      </form>
      {results && groups.length === 0 && <p className="muted py-4">{t("none")}</p>}
      {groups.map((group) => (
        <section key={group.key} className="space-y-3 pt-3" data-results={group.key}>
          <h2 className="h2">{group.title} <span className="font-normal text-muted tabular-nums">({group.hits.length})</span></h2>
          <ul className="rows">
            {group.hits.map((hit) => (
              <li key={hit.refId}>
                <Link href={`/lectures/${hit.lectureId}${group.anchor}`} className="group flex min-h-14 items-start gap-3 py-3.5">
                  <CourseTag courseId={hit.courseId} code={hit.code} className="min-w-14" />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block leading-snug font-medium underline-offset-4 group-hover:underline" data-lecture-title><bdi>{hit.number}. {hit.title}</bdi></span>
                    {hit.snippet && <span className="muted block"><MathText text={hit.snippet} /></span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
