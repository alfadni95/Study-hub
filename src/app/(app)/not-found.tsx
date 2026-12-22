import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations();
  return (
    <div className="space-y-5 py-10">
      <h1 className="h1">{t("errors.notFound")}</h1>
      <Link href="/" className="btn btn-primary">{t("nav.home")}</Link>
    </div>
  );
}
