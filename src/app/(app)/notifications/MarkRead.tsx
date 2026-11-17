"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markNotificationsRead } from "@/lib/actions/study";

/**
 * Marks the notifications read once they have been shown, then refreshes so the bell in the
 * header (part of the layout, which does not re-render on navigation) drops to zero.
 */
export function MarkRead() {
  const router = useRouter();
  useEffect(() => {
    void markNotificationsRead().then(() => router.refresh());
  }, [router]);
  return null;
}
