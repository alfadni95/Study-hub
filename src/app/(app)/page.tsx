import { getTranslations } from "next-intl/server";
import { requireUser } from "@/lib/auth";

export default async function HomePage() {
  const user = await requireUser();
  const t = await getTranslations("home");
  return <h1 className="h1">{t("welcome", { name: user.name })}</h1>;
}
