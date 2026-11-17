import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { listNotifications } from "@/lib/services/notifications";
import { MarkRead } from "./MarkRead";

const ICON: Record<string, string> = { NEW_LECTURE: "book", REPLY: "reply", DEADLINE: "clock" };
/** Isolates a name inside a sentence so Latin codes keep their order in Arabic (and the reverse). */
const iso = (text: string) => `\u2068${text}\u2069`;

export default async function NotificationsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const items = await listNotifications(user);
  return (
    <>
      <PageTitle back="/">{t("notifications.title")}</PageTitle>
      {items.some((item) => !item.readAt) && <MarkRead />}
      {items.length === 0 ? (
        <p className="card muted">{t("notifications.empty")}</p>
      ) : (
        <ul className="card divide-y divide-line p-0">
          {items.map((item) => {
            const href =
              item.kind === "DEADLINE" && item.assignment ? `/assignments#a-${item.assignment.id}` : item.lecture ? `/lectures/${item.lecture.id}${item.kind === "REPLY" ? "#discussion" : ""}` : "/";
            const text =
              item.kind === "NEW_LECTURE" && item.lecture
                ? t("notifications.newLecture", { what: iso(`${item.lecture.course.code} · ${item.lecture.number}. ${item.lecture.title}`) })
                : item.kind === "REPLY" && item.post
                  ? t("notifications.reply", { name: iso(item.post.user.name), title: iso(item.lecture?.title ?? "") })
                  : item.kind === "DEADLINE" && item.assignment
                    ? t("notifications.deadline", { what: iso(`${item.assignment.course.code} · ${item.assignment.title}`), due: iso(formatDateTime(item.assignment.dueAt, locale)) })
                    : "";
            return (
              <li key={item.id} data-notification={item.kind} data-unread={item.readAt ? undefined : ""}>
                <Link href={href} className={`flex min-h-16 items-center gap-3 px-4 py-2 ${item.readAt ? "" : "bg-accent-soft"}`}>
                  <Icon name={ICON[item.kind] ?? "bell"} className="size-5 text-accent" flip={item.kind === "REPLY"} />
                  <span className="min-w-0 flex-1">
                    <span className="block" dir="auto">{text}</span>
                    <span className="muted text-xs">{formatDateTime(item.createdAt, locale)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
