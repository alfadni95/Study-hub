import { getTranslations } from "next-intl/server";

/** The small "AI-generated" mark shown on everything Claude Code produced. */
export async function AiLabel() {
  const t = await getTranslations("pack");
  return (
    <span className="badge bg-warn-soft text-warn" title={t("aiHint")} data-ai-label>
      ✦ {t("ai")}
    </span>
  );
}
