import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";
import { requirePageRole } from "@/lib/auth";

export default async function AdminPage() {
  await requirePageRole("ADMIN");
  const t = await getTranslations("admin");
  const links = [
    { href: "/admin/users", label: t("users") },
    { href: "/admin/invites", label: t("invites") },
    { href: "/manage", label: t("courses") },
    { href: "/admin/storage", label: `${t("storage")} · ${t("backups")}` },
    { href: "/admin/tokens", label: t("tokens") },
    { href: "/manage/reports", label: t("reports") },
    { href: "/admin/jobs", label: t("jobs") },
  ];
  return (
    <>
      <h1 className="h1">{t("title")}</h1>
      <ul className="card divide-y divide-line p-0">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="flex min-h-14 items-center justify-between px-4">
              {link.label}
              <Icon name="chevron" flip className="size-4 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
