import { getTranslations } from "next-intl/server";
import { ConfirmButton } from "@/components/ActionForm";
import { PageTitle } from "@/components/PageTitle";
import { deleteInvite } from "@/lib/actions/admin";
import { requirePageRole } from "@/lib/auth";
import { getLocale } from "next-intl/server";
import { formatDateTime } from "@/lib/dates";
import { db } from "@/lib/db";
import { NewInvite } from "./NewInvite";

export default async function InvitesPage() {
  await requirePageRole("ADMIN");
  const t = await getTranslations();
  const invites = await db.invite.findMany({ orderBy: { createdAt: "desc" } });
  const now = new Date();
  const locale = await getLocale();
  return (
    <div className="space-y-8">
      <PageTitle back="/admin">{t("admin.invites")}</PageTitle>
      <section className="space-y-4">
        <h2 className="h2">{t("admin.newInvite")}</h2>
        <NewInvite />
      </section>
      <ul className="rows empty:hidden">
        {invites.map((invite) => (
          <li key={invite.id} className="flex items-center gap-3 py-3.5">
            <div className="min-w-0 flex-1 space-y-1">
              <span className="badge">{t(`roles.${invite.role}`)}</span>
              <div className="muted">
                {t("admin.uses", { uses: invite.uses, max: invite.maxUses })} ·{" "}
                {invite.expiresAt <= now ? t("admin.expired") : t("admin.expires", { date: formatDateTime(invite.expiresAt, locale) })}
              </div>
            </div>
            <form action={deleteInvite}>
              <input type="hidden" name="id" value={invite.id} />
              <ConfirmButton message={t("common.confirmDelete")}>{t("common.delete")}</ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
