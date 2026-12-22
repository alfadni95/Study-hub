import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { acceptInvite } from "@/lib/actions/auth";
import { findUsableInvite } from "@/lib/services/users";

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const t = await getTranslations();
  const invite = await findUsableInvite(token);
  if (!invite) {
    return (
      <div className="space-y-5">
        <h1 className="h1">{t("invite.title")}</h1>
        <p role="alert" className="text-danger">{t("errors.inviteInvalid")}</p>
        <Link href="/login" className="btn">{t("login.title")}</Link>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h1 className="h1">{t("invite.title")}</h1>
        <p className="muted">{t("invite.intro")} {t("invite.role", { role: t(`roles.${invite.role}`) })}</p>
      </div>
      <ActionForm action={acceptInvite.bind(null, token)}>
        <div>
          <label className="label" htmlFor="name">{t("invite.name")}</label>
          <input id="name" name="name" autoComplete="name" required maxLength={100} dir="auto" className="input" />
        </div>
        <div>
          <label className="label" htmlFor="email">{t("invite.email")}</label>
          <input id="email" name="email" type="email" dir="ltr" autoComplete="username" required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="password">{t("invite.password")}</label>
          <input id="password" name="password" type="password" dir="ltr" autoComplete="new-password" required minLength={8} className="input" />
        </div>
        <SubmitButton className="btn btn-primary min-h-12 w-full text-base">{t("invite.submit")}</SubmitButton>
      </ActionForm>
    </div>
  );
}
