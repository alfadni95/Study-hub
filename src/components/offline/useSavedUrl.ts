"use client";

import { useEffect, useState } from "react";
import { openSaved, savedBlob } from "@/lib/offline/store";

/**
 * The device copy of a stored file as a `blob:` URL, when this user saved it completely.
 * `ready` is false until the (local, quick) check is done, so callers can hold back their own
 * request to the server. The check runs once per file: a download that finishes while the page
 * is open is used from the next visit, without interrupting playback.
 */
export function useSavedUrl(fileId: string | null | undefined, userId: string | undefined): { ready: boolean; url: string | null } {
  const key = fileId && userId ? `${userId}:${fileId}` : null;
  const [state, setState] = useState<{ key: string | null; url: string | null }>({ key: null, url: null });

  useEffect(() => {
    if (!fileId || !userId) return;
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      const cache = await openSaved();
      const blob = cache ? await savedBlob(cache, fileId, userId).catch(() => null) : null;
      if (cancelled) return;
      url = blob ? URL.createObjectURL(blob) : null;
      setState({ key: `${userId}:${fileId}`, url });
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fileId, userId]);

  if (!key) return { ready: true, url: null };
  return state.key === key ? { ready: true, url: state.url } : { ready: false, url: null };
}
