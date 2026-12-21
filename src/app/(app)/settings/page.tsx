import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { Icon } from "@/components/Icon";
import { PushCard } from "@/components/PushCard";
import { changePassword, logout, switchLocale, switchTheme } from "@/lib/actions/auth";
import { requireUser } from "@/lib/auth";
import { vapidPublicKey } from "@/lib/services/push";

export default async function SettingsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const publicKey = await vapidPublicKey();
  return (
    <>
      <h1 className="h1">{t("settings.title")}</h1>
      <section className="card space-y-1">
        <h2 className="h2">{t("settings.account")}</h2>
        <p dir="auto">{user.name} · {t(`roles.${user.role}`)}</p>
        <p className="muted" dir="ltr">{user.email}</p>
      </section>
      <section className="card space-y-3">
        <h2 className="h2">{t("settings.language")}</h2>
        <form action={switchLocale} className="flex gap-2">
          {(["ar", "en"] as const).map((code) => (
            <button key={code} type="submit" name="locale" value={code} className={`chip min-h-11 px-5 ${locale === code ? "chip-on" : ""}`}>
              {code === "ar" ? "العربية" : "English"}
            </button>
          ))}
        </form>
      </section>
      <section className="card space-y-3">
        <h2 className="h2">{t("settings.theme")}</h2>
        <form action={switchTheme} className="flex flex-wrap gap-2">
          {(["system", "light", "dark"] as const).map((code) => (
            <button key={code} type="submit" name="theme" value={code} data-theme-choice={code} aria-pressed={user.theme === code} className={`chip min-h-11 px-5 ${user.theme === code ? "chip-on" : ""}`}>
              {t(`settings.themes.${code}`)}
            </button>
          ))}
        </form>
      </section>
      <section className="card space-y-3">
        <h2 className="h2">{t("settings.myCourses")}</h2>
        <p className="muted">{t("settings.myCoursesHint")}</p>
        <Link href="/courses" className="btn">{t("home.chooseCourses")}</Link>
      </section>
      <PushCard publicKey={publicKey} variant="settings" />
      <section className="card space-y-3">
        <h2 className="h2">{t("downloads.title")}</h2>
        <p className="muted">{t("downloads.hint")}</p>
        <Link href="/downloads" className="btn">{t("downloads.open")}</Link>
      </section>
      <section className="card space-y-3">
        <h2 className="h2">{t("settings.password")}</h2>
        <ActionForm action={changePassword} showSaved>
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
      </section>
      <form action={logout}>
        <button type="submit" className="btn w-full" data-logout>
          <Icon name="logout" flip />
          {t("nav.logout")}
        </button>
      </form>
    </>
  );
}
