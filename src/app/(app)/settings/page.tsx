import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { CourseTag } from "@/components/CourseTag";
import { Icon } from "@/components/Icon";
import { PushCard } from "@/components/PushCard";
import { changePassword, logout, switchLocale, switchTheme } from "@/lib/actions/auth";
import { requireUser } from "@/lib/auth";
import { courseCards } from "@/lib/services/courseCards";
import { vapidPublicKey } from "@/lib/services/push";

/** One setting on the account page: its name, a line about it, and its control. */
const ROW = "flex flex-wrap items-center gap-x-4 gap-y-2.5 py-4";

export default async function SettingsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const publicKey = await vapidPublicKey();
  const mine = (await courseCards(user)).filter((course) => course.mine);
  return (
    <>
      <div className="space-y-1">
        <h1 className="h1">{t("settings.title")}</h1>
        <p><bdi>{user.name}</bdi> · {t(`roles.${user.role}`)}</p>
        <p className="muted break-all"><bdi dir="ltr">{user.email}</bdi></p>
      </div>
      <div className="rows">
        <section className={ROW}>
          <h2 className="grow font-medium">{t("settings.language")}</h2>
          <form action={switchLocale} className="flex gap-2">
            {(["ar", "en"] as const).map((code) => (
              <button key={code} type="submit" name="locale" value={code} lang={code} aria-pressed={locale === code} className={`chip min-h-11 px-4 ${locale === code ? "chip-on" : ""}`}>
                {code === "ar" ? "العربية" : "English"}
              </button>
            ))}
          </form>
        </section>
        <section className={ROW}>
          <h2 className="grow font-medium">{t("settings.theme")}</h2>
          <form action={switchTheme} className="flex gap-2">
            {(["system", "light", "dark"] as const).map((code) => (
              <button key={code} type="submit" name="theme" value={code} data-theme-choice={code} aria-pressed={user.theme === code} className={`chip min-h-11 px-4 ${user.theme === code ? "chip-on" : ""}`}>
                {t(`settings.themes.${code}`)}
              </button>
            ))}
          </form>
        </section>
        <Link href="/courses" className="group flex items-center gap-4 py-4" data-my-courses>
          <span className="min-w-0 flex-1 space-y-1.5">
            <span className="block font-medium underline-offset-4 group-hover:underline">{t("settings.myCourses")}</span>
            {mine.length > 0 ? (
              <span className="flex flex-wrap gap-1.5">{mine.map((course) => <CourseTag key={course.id} courseId={course.id} code={course.code} />)}</span>
            ) : (
              <span className="muted block">{t("settings.myCoursesHint")}</span>
            )}
          </span>
          <Icon name="chevron" flip className="size-4 text-muted" />
        </Link>
        <Link href="/downloads" className="group flex items-center gap-4 py-4">
          <span className="min-w-0 flex-1">
            <span className="block font-medium underline-offset-4 group-hover:underline">{t("downloads.title")}</span>
            <span className="muted block">{t("downloads.hint")}</span>
          </span>
          <Icon name="chevron" flip className="size-4 text-muted" />
        </Link>
        <PushCard publicKey={publicKey} variant="settings" />
        <details className="fold" data-password>
          <summary className="font-medium">{t("settings.password")}</summary>
          <ActionForm action={changePassword} showSaved className="max-w-sm space-y-3 pb-5">
            <div>
              <label className="label" htmlFor="current">{t("settings.current")}</label>
              <input id="current" name="current" type="password" dir="ltr" autoComplete="current-password" required className="input" />
            </div>
            <div>
              <label className="label" htmlFor="new">{t("settings.new")}</label>
              <input id="new" name="new" type="password" dir="ltr" autoComplete="new-password" required minLength={8} className="input" />
            </div>
            <SubmitButton>{t("common.save")}</SubmitButton>
          </ActionForm>
        </details>
      </div>
      <form action={logout}>
        <button type="submit" className="btn" data-logout>
          <Icon name="logout" flip />
          {t("nav.logout")}
        </button>
      </form>
    </>
  );
}
