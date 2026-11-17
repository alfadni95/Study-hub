import { AppShell } from "@/components/AppShell";
import { requireUser } from "@/lib/auth";
import { ensureDeadlineNotifications, unreadNotificationCount } from "@/lib/services/notifications";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  await ensureDeadlineNotifications(user);
  return <AppShell user={user} unread={await unreadNotificationCount(user)}>{children}</AppShell>;
}
