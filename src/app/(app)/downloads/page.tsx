import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/PageTitle";
import { DownloadsList } from "@/components/offline/DownloadsList";
import { requireUser } from "@/lib/auth";
import { courseChannels } from "@/lib/services/courseCards";

/** My downloads: the lecture files this user saved on this device (they live in the browser only). */
export default async function DownloadsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  return (
    <>
      <PageTitle back="/settings">{t("downloads.title")}</PageTitle>
      <DownloadsList userId={user.id} channels={await courseChannels()} />
    </>
  );
}
