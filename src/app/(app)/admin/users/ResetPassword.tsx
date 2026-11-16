"use client";

import { useTranslations } from "next-intl";
import { ActionForm, CopyField, SubmitButton } from "@/components/ActionForm";
import { resetPassword } from "@/lib/actions/admin";

export function ResetPassword({ id, name }: { id: string; name: string }) {
  const t = useTranslations("admin");
  return (
    <ActionForm
      action={resetPassword}
      className="space-y-2"
      result={(data) => (
        <div className="space-y-1">
          <p className="text-sm">{t("tempPassword", { name })}</p>
          <CopyField value={data.tempPassword} />
        </div>
      )}
    >
      <input type="hidden" name="id" value={id} />
      <SubmitButton className="btn">{t("resetPassword")}</SubmitButton>
    </ActionForm>
  );
}
