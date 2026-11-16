import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations();
  return (
    <div className="card space-y-3 text-center">
      <p>{t("errors.notFound")}</p>
      <Link href="/" className="btn">{t("nav.home")}</Link>
    </div>
  );
}
