import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { login } from "@/lib/actions/auth";
import { currentUser } from "@/lib/auth";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const t = await getTranslations("login");
  return (
    <div className="space-y-5">
      <h1 className="h1">{t("title")}</h1>
      <ActionForm action={login}>
        <div>
          <label className="label" htmlFor="email">{t("email")}</label>
          <input id="email" name="email" type="email" dir="ltr" autoComplete="username" required className="input" />
        </div>
        <div>
          <label className="label" htmlFor="password">{t("password")}</label>
          <input id="password" name="password" type="password" dir="ltr" autoComplete="current-password" required className="input" />
        </div>
        <SubmitButton className="btn btn-primary min-h-12 w-full text-base">{t("submit")}</SubmitButton>
      </ActionForm>
      <p className="muted">{t("hint")}</p>
    </div>
  );
}
