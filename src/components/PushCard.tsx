"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/Icon";
import { pushState, subscribePush, unsubscribePush } from "@/lib/actions/push";

// Phone notifications on this device (docs/superpowers/specs/2026-12-02-push-notifications-design.md).
// Settings always shows the card; Home shows it once, as an invitation, while it is off.

type State = "checking" | "unsupported" | "ios-install" | "denied" | "off" | "busy" | "on" | "failed";

const DISMISSED = "sh-push-invite-dismissed";

/** The VAPID public key (base64url) as the bytes PushManager.subscribe expects. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const pushPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const dismissed = () => {
  try {
    return localStorage.getItem(DISMISSED) === "1";
  } catch {
    return false;
  }
};

async function currentState(): Promise<State> {
  if (!pushPossible()) return isIOS() && !standalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  return subscription && (await pushState(subscription.endpoint)) ? "on" : "off";
}

export function PushCard({ publicKey, variant }: { publicKey: string; variant: "settings" | "home" }) {
  const t = useTranslations("push");
  const [state, setState] = useState<State>("checking");
  const [hidden, setHidden] = useState(variant === "home");

  useEffect(() => {
    let live = true;
    currentState()
      .catch((): State => "unsupported")
      .then((found) => {
        if (!live) return;
        setState(found);
        // Home invites once: only while it is off and until "Not now".
        if (variant === "home") setHidden(found !== "off" || dismissed());
      });
    return () => {
      live = false;
    };
  }, [variant]);

  async function enable() {
    setState("busy");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const result = await subscribePush(subscription.toJSON());
      setState(result.error ? "failed" : "on");
    } catch {
      setState("failed");
    }
  }

  async function disable() {
    setState("busy");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setState("off");
    } catch {
      setState("failed");
    }
  }

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      // private window: it just comes back next time
    }
    setHidden(true);
  }

  if (hidden || (state === "checking" && variant === "home")) return null;

  const enableButton = (
    <button type="button" className={variant === "home" ? "btn btn-primary" : "btn"} data-action="push-enable" disabled={state === "busy"} onClick={() => void enable()}>
      <Icon name="bell" className="size-4" />
      <span>{t("enable")}</span>
    </button>
  );
  const body = (
    <>
      {state === "unsupported" && <p className="muted">{t("unsupported")}</p>}
      {state === "ios-install" && <p className="muted">{t("iosInstall")}</p>}
      {state === "denied" && <p className="text-sm text-warn">{t("denied")}</p>}
      {state === "failed" && <p className="text-danger" role="alert">{t("failed")}</p>}
      {state === "on" && (
        <p className="flex items-center gap-2 text-ok" role="status">
          <Icon name="check" className="size-4" />
          <span>{t("enabled")}</span>
        </p>
      )}
      {(state === "off" || state === "failed" || (state === "busy" && variant === "home")) && enableButton}
      {state === "on" && variant === "settings" && (
        <button type="button" className="btn" data-action="push-disable" onClick={() => void disable()}>
          {t("disable")}
        </button>
      )}
      {state === "busy" && variant === "settings" && <p className="muted" role="status">{t("working")}</p>}
    </>
  );

  if (variant === "home") {
    return (
      <section className="card space-y-3 border-accent bg-accent-soft" data-push="home" data-state={state}>
        <p className="flex items-start gap-2">
          <Icon name="bell" className="mt-0.5 size-5 shrink-0 text-accent" />
          <span>{t("invite")}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {body}
          {state !== "on" && (
            <button type="button" className="btn btn-ghost" data-action="push-dismiss" onClick={dismiss}>
              {t("dismiss")}
            </button>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className="space-y-3 py-4" data-push="settings" data-state={state}>
      <div>
        <h2 className="font-medium">{t("title")}</h2>
        <p className="muted">{t("hint")}</p>
      </div>
      {body}
    </section>
  );
}
