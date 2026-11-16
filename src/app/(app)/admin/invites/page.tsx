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
    <>
      <PageTitle back="/admin">{t("admin.invites")}</PageTitle>
      <section className="card space-y-3">
        <h2 className="h2">{t("admin.newInvite")}</h2>
        <NewInvite />
      </section>
      <ul className="space-y-2">
        {invites.map((invite) => (
          <li key={invite.id} className="card flex items-center gap-3">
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
    </>
  );
}
