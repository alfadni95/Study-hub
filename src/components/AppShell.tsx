import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { User } from "@/generated/prisma/client";
import { isAdmin, isStaff } from "@/lib/permissions";
import { courseCards, shownCourses } from "@/lib/services/courseCards";
import { Icon } from "./Icon";
import { LanguageSwitch } from "./LanguageSwitch";
import { Logo } from "./Logo";
import { NavLink } from "./NavLink";

type Item = { href: string; icon: string; label: string; also?: string[] };

/** Phones: a header and a bottom tab bar. Wide screens: a side rail with the sections and my courses. */
export async function AppShell({ user, unread, children }: { user: User; unread: number; children: React.ReactNode }) {
  const t = await getTranslations();
  const courses = shownCourses(await courseCards(user));
  const main: Item[] = [
    { href: "/", icon: "home", label: t("nav.home") },
    { href: "/courses", icon: "book", label: t("nav.courses"), also: ["/lectures"] },
    { href: "/assignments", icon: "clipboard", label: t("nav.assignments") },
  ];
  const manage: Item = { href: "/manage", icon: "wrench", label: t("nav.manage") };
  const admin: Item = { href: "/admin", icon: "shield", label: t("nav.admin") };
  const account: Item = { href: "/settings", icon: "user", label: t("nav.settings"), also: ["/downloads"] };
  const count = unread > 99 ? "99+" : unread;
  return (
    <div className="mx-auto min-h-dvh max-w-[100rem] lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto border-e border-line px-4 py-6 lg:flex" data-rail>
        <Link href="/" className="mb-5 px-3"><Logo name={t("app.name")} /></Link>
        <nav className="space-y-1" aria-label={t("nav.main")}>
          {main.map((item) => (
            <NavLink key={item.href} href={item.href} also={item.also} variant="rail"><Icon name={item.icon} />{item.label}</NavLink>
          ))}
          <NavLink href="/search" variant="rail"><Icon name="search" />{t("nav.search")}</NavLink>
          <NavLink href="/notifications" variant="rail" data-bell={unread}>
            <Icon name="bell" />
            {t("nav.notifications")}
            {unread > 0 && <span className="ms-auto min-w-6 rounded-full bg-danger px-1.5 text-center text-xs leading-6 font-semibold text-bg">{count}</span>}
          </NavLink>
        </nav>
        {courses.length > 0 && (
          <nav className="mt-3 space-y-0.5 border-t border-line pt-3" aria-label={t("home.myCourses")} data-rail-courses>
            {courses.map((course) => (
              <NavLink key={course.id} href={`/courses/${course.id}`} variant="course">
                <span className="size-3.5 shrink-0 rounded-[5px] bg-ch" data-ch={course.channel} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-start" title={course.title}><bdi>{course.code}</bdi></span>
                <span className="text-muted tabular-nums" aria-label={t("course.progress", { done: course.lectures.filter((l) => l.done).length, total: course.lectures.length })}>
                  <bdi dir="ltr">{course.lectures.filter((l) => l.done).length} / {course.lectures.length}</bdi>
                </span>
              </NavLink>
            ))}
          </nav>
        )}
        <div className="mt-auto space-y-1 pt-4">
          {isStaff(user) && <NavLink href={manage.href} variant="rail"><Icon name={manage.icon} />{manage.label}</NavLink>}
          {isAdmin(user) && <NavLink href={admin.href} variant="rail"><Icon name={admin.icon} />{admin.label}</NavLink>}
          <NavLink href={account.href} also={account.also} variant="rail"><Icon name={account.icon} />{account.label}</NavLink>
          <LanguageSwitch />
        </div>
      </aside>
      <div className="min-w-0">
        <header data-top className="sticky top-0 z-20 flex items-center gap-1 bg-bg/95 px-4 py-2 backdrop-blur lg:hidden">
          <Link href="/" className="me-auto flex min-h-11 items-center"><Logo name={t("app.name")} /></Link>
          <Link href="/search" className="btn btn-ghost px-3" aria-label={t("nav.search")} title={t("nav.search")}>
            <Icon name="search" className="size-5.5" />
          </Link>
          <Link href="/notifications" className="btn btn-ghost relative -me-2 px-3" aria-label={unread > 0 ? `${t("nav.notifications")} (${count})` : t("nav.notifications")} title={t("nav.notifications")} data-bell={unread}>
            <Icon name="bell" className="size-5.5" />
            {unread > 0 && <span className="absolute end-0.5 top-0.5 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-semibold text-bg">{count}</span>}
          </Link>
        </header>
        {/* Pages are one readable column; one that lays itself out for wide screens says so with data-wide. */}
        <main className="mx-auto w-full max-w-3xl space-y-5 px-4 pt-2 pb-28 has-[[data-wide]]:max-w-[77rem] lg:px-9 lg:pt-7 lg:pb-14">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-bg px-1 pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label={t("nav.main")} data-tabs>
        {[...main, ...(isStaff(user) ? [{ ...manage, also: ["/admin"] }] : []), account].map((item) => (
          <NavLink key={item.href} href={item.href} also={item.also} variant="bottom">
            <Icon name={item.icon} className="size-5.5" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
