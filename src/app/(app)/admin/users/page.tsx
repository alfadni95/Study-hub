import { getTranslations } from "next-intl/server";
import { setUserActive } from "@/lib/actions/admin";
import { requirePageRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { PageTitle } from "@/components/PageTitle";
import { ResetPassword } from "./ResetPassword";

export default async function UsersPage() {
  const me = await requirePageRole("ADMIN");
  const t = await getTranslations();
  const users = await db.user.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] });
  return (
    <>
      <PageTitle back="/admin">{t("admin.users")} ({users.length})</PageTitle>
      <ul className="space-y-2">
        {users.map((user) => (
          <li key={user.id} className="card space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium" dir="auto">{user.name}</span>
              <span className="badge">{t(`roles.${user.role}`)}</span>
              {user.id === me.id && <span className="muted">({t("admin.you")})</span>}
              {!user.active && <span className="badge bg-danger-soft text-danger">{t("admin.inactive")}</span>}
            </div>
            <div className="muted break-all" dir="ltr">{user.email}</div>
            {user.id !== me.id && (
              <div className="flex flex-wrap items-start gap-2">
                <form action={setUserActive}>
                  <input type="hidden" name="id" value={user.id} />
                  <input type="hidden" name="active" value={String(!user.active)} />
                  <button type="submit" className={user.active ? "btn btn-danger" : "btn"}>
                    {user.active ? t("admin.deactivate") : t("admin.activate")}
                  </button>
                </form>
                <ResetPassword id={user.id} name={user.name} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
