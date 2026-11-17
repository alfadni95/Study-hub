import { getLocale, getTranslations } from "next-intl/server";
import { ConfirmButton } from "@/components/ActionForm";
import { PageTitle } from "@/components/PageTitle";
import { revokeApiToken } from "@/lib/actions/pack";
import { requirePageRole } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { listApiTokens } from "@/lib/services/tokens";
import { NewToken } from "./NewToken";

export default async function TokensPage() {
  const admin = await requirePageRole("ADMIN");
  const t = await getTranslations();
  const locale = await getLocale();
  const tokens = await listApiTokens(admin);
  return (
    <>
      <PageTitle back="/admin">{t("admin.tokens")}</PageTitle>
      <section className="card space-y-3">
        <p className="muted">{t("admin.tokenHint")}</p>
        <NewToken />
      </section>
      {tokens.length === 0 ? (
        <p className="card muted">{t("admin.noTokens")}</p>
      ) : (
        <ul className="space-y-2">
          {tokens.map((token) => (
            <li key={token.id} className="card flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" dir="auto">{token.name}</p>
                <p className="muted">
                  {token.revokedAt ? t("admin.revoked") : token.lastUsedAt ? t("admin.lastUsed", { date: formatDateTime(token.lastUsedAt, locale) }) : t("admin.neverUsed")}
                </p>
              </div>
              {!token.revokedAt && (
                <form action={revokeApiToken}>
                  <input type="hidden" name="id" value={token.id} />
                  <ConfirmButton message={t("common.confirmDelete")}>{t("admin.revoke")}</ConfirmButton>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
