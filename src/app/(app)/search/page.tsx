import Link from "next/link";
import { getTranslations } from "next-intl/server";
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
      ]
    : [];
  const total = groups.reduce((sum, group) => sum + group.hits.length, 0);
  return (
    <>
      <PageTitle back="/">{t("title")}</PageTitle>
      <form action="/search" role="search" className="flex gap-2">
        <input name="q" type="search" defaultValue={q} dir="auto" autoFocus placeholder={t("placeholder")} aria-label={t("title")} className="input flex-1" />
        <button type="submit" className="btn btn-primary">{t("go")}</button>
      </form>
      {results && total === 0 && <p className="card muted">{t("none")}</p>}
      {groups.filter((group) => group.hits.length > 0).map((group) => (
        <section key={group.key} className="space-y-2" data-results={group.key}>
          <h2 className="h2">{group.title} ({group.hits.length})</h2>
          <ul className="card divide-y divide-line p-0">
            {group.hits.map((hit) => (
              <li key={hit.refId}>
                <Link href={`/lectures/${hit.lectureId}${group.anchor}`} className="block min-h-14 px-4 py-2">
                  <span className="block font-medium" dir="auto">{hit.title}</span>
                  {hit.snippet && <span className="muted block text-sm"><MathText text={hit.snippet} /></span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
