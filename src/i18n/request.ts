import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";

export const LOCALE_COOKIE = "sh_locale";
/** The chosen theme (system | light | dark), kept in sync with the user's saved choice like the language. */
export const THEME_COOKIE = "sh_theme";
export type Locale = "ar" | "en";

/** The language is remembered in a cookie that is kept in sync with the user's saved choice. */
export default getRequestConfig(async () => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = value === "en" ? "en" : "ar";
  return {
    locale,
    timeZone: "Asia/Riyadh",
    messages: (await import(`./${locale}.json`)).default,
  };
});
