"use client";

import { useTranslations } from "next-intl";
import { ActionForm, CopyField, SubmitButton } from "@/components/ActionForm";
import { createInvite } from "@/lib/actions/admin";

export function NewInvite() {
  const t = useTranslations();
  return (
    <ActionForm
      action={createInvite}
      result={(data) => (
        <div className="space-y-1 rounded-xl bg-accent-soft p-3">
          <p className="text-sm">{t("admin.inviteReady")}</p>
          <CopyField value={data.url} />
        </div>
      )}
    >
      <div className="grid grid-cols-3 items-end gap-2">
        <div>
          <label className="label" htmlFor="role">{t("admin.role")}</label>
          <select id="role" name="role" defaultValue="STUDENT" className="input">
            {(["STUDENT", "INSTRUCTOR", "ADMIN"] as const).map((role) => (
              <option key={role} value={role}>{t(`roles.${role}`)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="expiresInDays">{t("admin.expiresInDays")}</label>
          <input id="expiresInDays" name="expiresInDays" type="number" min={1} max={365} defaultValue={14} required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="maxUses">{t("admin.maxUses")}</label>
          <input id="maxUses" name="maxUses" type="number" min={1} max={1000} defaultValue={60} required className="input" />
        </div>
      </div>
      <SubmitButton>{t("admin.createInvite")}</SubmitButton>
    </ActionForm>
  );
}
