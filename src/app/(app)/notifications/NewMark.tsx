"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

/**
 * «New» beside a notification that was unread when the page was opened. Opening the list marks
 * everything read and refreshes it, so the mark keeps its first value until the student leaves.
 */
export function NewMark({ unread }: { unread: boolean }) {
  const t = useTranslations("notifications");
  const [isNew] = useState(unread);
  return isNew && <span className="badge shrink-0 bg-accent text-accent-fg" data-new>{t("new")}</span>;
}
