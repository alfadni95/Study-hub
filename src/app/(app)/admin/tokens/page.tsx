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
    <div className="space-y-8">
      <PageTitle back="/admin">{t("admin.tokens")}</PageTitle>
      <section className="space-y-4">
        <p className="muted">{t("admin.tokenHint")}</p>
        <NewToken />
      </section>
      {tokens.length === 0 ? (
        <p className="muted">{t("admin.noTokens")}</p>
      ) : (
        <ul className="rows">
          {tokens.map((token) => (
            <li key={token.id} className="flex items-center gap-3 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="leading-snug font-medium"><bdi>{token.name}</bdi></p>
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
    </div>
  );
}
