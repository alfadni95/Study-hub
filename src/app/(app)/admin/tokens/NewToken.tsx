"use client";

import { useTranslations } from "next-intl";
import { ActionForm, CopyField, SubmitButton } from "@/components/ActionForm";
import { createApiToken } from "@/lib/actions/pack";

export function NewToken() {
  const t = useTranslations("admin");
  return (
    <ActionForm
      action={createApiToken}
      resetOnSuccess
      result={(data) => (
        <div className="space-y-1 rounded-xl bg-accent-soft p-3">
          <p className="text-sm">{t("tokenReady")}</p>
          <CopyField value={data.token} />
        </div>
      )}
    >
      <input name="name" required maxLength={100} placeholder={t("tokenName")} aria-label={t("tokenName")} dir="auto" className="input" />
      <SubmitButton>{t("createToken")}</SubmitButton>
    </ActionForm>
  );
}
