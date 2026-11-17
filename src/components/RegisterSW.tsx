"use client";

import { useEffect } from "react";

/** Registers the service worker that makes the site installable (see public/sw.js). */
export function RegisterSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
