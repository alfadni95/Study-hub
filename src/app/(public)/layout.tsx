import { getTranslations } from "next-intl/server";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { Logo } from "@/components/Logo";
import { Traces } from "@/components/Traces";

/** Pages before login: the form, and the six signals above it on phones or beside it on wide screens. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("app");
  return (
    <div className="mx-auto grid min-h-dvh max-w-[100rem] grid-cols-1 grid-rows-[auto_auto_1fr] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr]">
      <header className="mx-auto flex w-full max-w-md items-center justify-between px-5 pt-3 lg:pt-8">
        <Logo name={t("name")} />
        <LanguageSwitch />
      </header>
      <Traces className="mx-auto mt-3 h-36 w-[calc(100%-2.5rem)] max-w-[25.5rem] px-5 py-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:m-5 lg:h-auto lg:w-auto lg:max-w-none lg:gap-4 lg:px-12 lg:py-14" />
      <main className="mx-auto flex w-full max-w-md flex-col px-5 pt-7 pb-6 lg:justify-center lg:pb-24">{children}</main>
    </div>
  );
}
