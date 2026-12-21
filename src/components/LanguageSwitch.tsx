import { getLocale, getTranslations } from "next-intl/server";
import { switchLocale } from "@/lib/actions/auth";
import { Icon } from "./Icon";

export async function LanguageSwitch() {
  const locale = await getLocale();
  const t = await getTranslations("nav");
  return (
    <form action={switchLocale}>
      <input type="hidden" name="locale" value={locale === "ar" ? "en" : "ar"} />
      <button type="submit" className="btn btn-ghost gap-3 px-3 lg:w-full lg:justify-start lg:text-base lg:font-normal" lang={locale === "ar" ? "en" : "ar"}>
        <Icon name="globe" />
        {t("language")}
      </button>
    </form>
  );
}
