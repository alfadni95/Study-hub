import { getLocale, getTranslations } from "next-intl/server";
import { switchLocale } from "@/lib/actions/auth";

export async function LanguageSwitch() {
  const locale = await getLocale();
  const t = await getTranslations("nav");
  return (
    <form action={switchLocale}>
      <input type="hidden" name="locale" value={locale === "ar" ? "en" : "ar"} />
      <button type="submit" className="btn btn-ghost px-3" lang={locale === "ar" ? "en" : "ar"}>
        {t("language")}
      </button>
    </form>
  );
}
