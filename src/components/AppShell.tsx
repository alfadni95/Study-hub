import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { User } from "@/generated/prisma/client";
import { logout } from "@/lib/actions/auth";
import { isAdmin, isStaff } from "@/lib/permissions";
import { Icon } from "./Icon";
import { LanguageSwitch } from "./LanguageSwitch";
import { NavLink } from "./NavLink";

/** Header + bottom tab bar (phones) / top links (wide screens). */
export async function AppShell({ user, unread, children }: { user: User; unread: number; children: React.ReactNode }) {
  const t = await getTranslations();
  const items = [
    { href: "/", icon: "home", label: t("nav.home") },
    { href: "/courses", icon: "book", label: t("nav.courses") },
    { href: "/assignments", icon: "clipboard", label: t("nav.assignments") },
    ...(isStaff(user) ? [{ href: "/manage", icon: "wrench", label: t("nav.manage") }] : []),
    ...(isAdmin(user) ? [{ href: "/admin", icon: "shield", label: t("nav.admin") }] : []),
    { href: "/settings", icon: "gear", label: t("nav.settings") },
  ];
  return (
    <div className="mx-auto min-h-dvh max-w-3xl">
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-bg/95 px-4 py-2 backdrop-blur">
        <Link href="/" className="text-lg font-semibold text-accent">{t("app.name")}</Link>
        <nav className="ms-4 hidden flex-1 items-center gap-1 md:flex">
          {items.map((item) => (
            <NavLink key={item.href} href={item.href} variant="top">{item.label}</NavLink>
          ))}
        </nav>
        <div className="ms-auto flex items-center">
          <Link href="/search" className="btn btn-ghost px-3" aria-label={t("nav.search")} title={t("nav.search")}>
            <Icon name="search" />
          </Link>
          <Link href="/notifications" className="btn btn-ghost relative px-3" aria-label={t("nav.notifications")} title={t("nav.notifications")} data-bell={unread}>
            <Icon name="bell" />
            {unread > 0 && (
              <span className="absolute end-1 top-1 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 text-white">{unread > 99 ? "99+" : unread}</span>
            )}
          </Link>
          <LanguageSwitch />
          <form action={logout}>
            <button type="submit" className="btn btn-ghost px-3" aria-label={t("nav.logout")} title={t("nav.logout")}>
              <Icon name="logout" flip />
            </button>
          </form>
        </div>
      </header>
      <main className="space-y-4 px-4 pt-4 pb-28 md:pb-10">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map((item) => (
          <NavLink key={item.href} href={item.href} variant="bottom">
            <Icon name={item.icon} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
