import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Icon } from "./Icon";

/** Page heading with an optional back link and trailing actions. */
export async function PageTitle({ back, children, actions }: { back?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  const t = await getTranslations("common");
  return (
    <div className="flex items-center gap-1">
      {back && (
        <Link href={back} aria-label={t("back")} className="btn btn-ghost -ms-3 px-3">
          <Icon name="chevron" className="size-5 rotate-180" flip />
        </Link>
      )}
      <h1 className="h1 min-w-0 flex-1" dir="auto">{children}</h1>
      {actions}
    </div>
  );
}
