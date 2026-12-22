import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CourseTag } from "@/components/CourseTag";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { shortTitle } from "@/lib/lectureTitle";
import { listNotifications } from "@/lib/services/notifications";
import { MarkRead } from "./MarkRead";
import { NewMark } from "./NewMark";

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
        <p className="muted py-4">{t("notifications.empty")}</p>
      ) : (
        <ul className="rows">
          {items.map((item) => {
            const { lecture, assignment } = item;
            const course = (lecture ?? assignment)?.course;
            const title = lecture ? shortTitle(lecture.title, lecture.number) : "";
            const href =
              item.kind === "DEADLINE" && assignment ? `/assignments#a-${assignment.id}` : lecture ? `/lectures/${lecture.id}${item.kind === "REPLY" ? "#discussion" : ""}` : "/";
            const text =
              item.kind === "NEW_LECTURE" && lecture
                ? t("notifications.newLecture", { what: iso(`${lecture.number}. ${title}`) })
                : item.kind === "REPLY" && item.post
                  ? t("notifications.reply", { name: iso(item.post.user.name), title: iso(title) })
                  : item.kind === "DEADLINE" && assignment
                    ? t("notifications.deadline", { what: iso(assignment.title), due: iso(formatDateTime(assignment.dueAt, locale)) })
                    : "";
            return (
              <li key={item.id} data-notification={item.kind}>
                <Link href={href} className="group flex min-h-16 items-start gap-3.5 py-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-soft">
                    <Icon name={ICON[item.kind] ?? "bell"} flip={item.kind === "REPLY"} />
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block leading-snug font-medium underline-offset-4 group-hover:underline" dir="auto">{text}</span>
                    <span className="muted flex flex-wrap items-center gap-2">
                      {course && <CourseTag courseId={course.id} code={course.code} />}
                      {formatDateTime(item.createdAt, locale)}
                    </span>
                  </span>
                  <NewMark unread={!item.readAt} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
