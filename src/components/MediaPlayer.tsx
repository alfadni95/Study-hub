"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { setPlaybackSpeed } from "@/lib/actions/study";
import type { OfflineContext } from "@/lib/offline/store";
import { SaveOffline } from "./offline/SaveOffline";
import { useSavedUrl } from "./offline/useSavedUrl";
import { clock } from "@/lib/clock";
import { Icon } from "./Icon";
import { registerMedia, requestNote } from "./studyBus";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

// One speed for every player on the page. It starts from the value saved on the user's account
// and each change is saved back, so it follows the student across lectures and devices.
let currentSpeed: number | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function changeSpeed(value: number) {
  currentSpeed = value;
  listeners.forEach((listener) => listener());
  void setPlaybackSpeed(value);
}

export type Track = {
  id: string;
  label: string;
  src: string;
  /** The stored file behind `src`, for saving it on the device. */
  fileId: string;
  size: number;
  mime: string;
  poster?: string | null;
  /** Where this student stopped last time (seconds), if anywhere. */
  position?: number;
  /** Shown under the player while a lighter version is still being prepared. */
  optimizing?: number | null;
};

/**
 * Video or audio player: speed button (pitch stays natural), ±10 s, full screen for video,
 * "Add note" at the current moment, and it remembers where the student stopped.
 */
export function MediaPlayer({ kind, tracks, initialSpeed, offline }: { kind: "video" | "audio"; tracks: Track[]; initialSpeed: number; offline?: OfflineContext }) {
  const t = useTranslations("lecture");
  const element = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [trackId, setTrackId] = useState(tracks[0]?.id);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const speed = useSyncExternalStore(subscribe, () => currentSpeed ?? initialSpeed, () => initialSpeed);
  const track = tracks.find((item) => item.id === trackId) ?? tracks[0];
  const lastSaved = useRef(-1);
  // Only a recording the student actually played or moved in is saved; otherwise an untouched
  // player on the same page would record "0:00" on leaving and hide the real last position.
  const touched = useRef(false);
  const pendingSeek = useRef<number | null>(null);
  // A copy saved on this device plays without data; until that local check is done, no src is set.
  const saved = useSavedUrl(track?.fileId, offline?.userId);

  /** Sends the position to the server; `keepalive` lets it finish while the page is closing. */
  const save = useCallback(
    (el: HTMLMediaElement | null = element.current) => {
      if (!el || !track || !touched.current || !Number.isFinite(el.duration) || el.duration <= 0) return;
      if (Math.abs(el.currentTime - lastSaved.current) < 1) return;
      lastSaved.current = el.currentTime;
      void fetch("/api/progress", {
        method: "POST",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resourceId: track.id, position: el.currentTime, duration: el.duration }),
      }).catch(() => undefined);
    },
    [track],
  );

  useEffect(() => {
    if (!element.current) return;
    element.current.preservesPitch = true;
    element.current.playbackRate = speed;
  }, [speed, trackId]);

  // Save when the student leaves: tab hidden, page closed, or moving to another page of the site.
  useEffect(() => {
    // Keep hold of the element: when this page is left through a link inside the site, React
    // has already let go of it by the time the clean-up below runs.
    const el = element.current;
    const onHide = () => {
      if (document.visibilityState === "hidden") save(el);
    };
    const onPageHide = () => save(el);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
      save(el);
    };
  }, [save, trackId]);

  // Let the notes panel read the current time and jump to a note's moment (on any track).
  useEffect(() => {
    const unregister = tracks.map((item) =>
      registerMedia(item.id, {
        getTime: () => (item.id === trackId ? (element.current?.currentTime ?? 0) : 0),
        seek: (seconds) => {
          if (item.id !== trackId) {
            save();
            touched.current = false;
            pendingSeek.current = seconds;
            setTrackId(item.id);
          } else if (element.current) {
            element.current.currentTime = seconds;
            setTime(seconds);
          }
        },
      }),
    );
    return () => unregister.forEach((stop) => stop());
  }, [tracks, trackId, save]);

  // When the track's length is known, resume where the student left (or at a note's moment).
  // A native listener rather than `onLoadedMetadata`: the page is drawn on the server and the
  // browser may read the metadata before React hydrates, so the event can come too early to be
  // seen; an element that already has its metadata is handled at once.
  useEffect(() => {
    const el = element.current;
    if (!el || !track) return;
    const onMetadata = () => {
      setDuration(el.duration);
      el.playbackRate = speed;
      const target = pendingSeek.current ?? track.position ?? 0;
      const fromNote = pendingSeek.current !== null;
      pendingSeek.current = null;
      // Resume, unless the student was at the very start or the very end.
      if (fromNote || (target > 5 && target < el.duration - 5)) {
        el.currentTime = target;
        setTime(target);
        lastSaved.current = target;
        if (!fromNote) setResumedAt(target);
      }
    };
    if (el.readyState >= HTMLMediaElement.HAVE_METADATA) onMetadata();
    else el.addEventListener("loadedmetadata", onMetadata, { once: true });
    return () => el.removeEventListener("loadedmetadata", onMetadata);
    // Once per track: the speed is applied by its own effect and must not trigger a new resume.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  if (!track) return null;
  const Media = kind;
  const skip = (seconds: number) => {
    const el = element.current;
    if (el) el.currentTime = Math.min(Math.max(0, el.currentTime + seconds), el.duration || 0);
  };
  const fullscreen = () => {
    const el = element.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (el?.requestFullscreen) void el.requestFullscreen();
    else el?.webkitEnterFullscreen?.(); // iPhone
  };

  const media = (
    <Media
      ref={element}
      key={track.id}
      src={saved.ready ? (saved.url ?? track.src) : undefined}
      preload="metadata"
      {...(kind === "video" ? { controls: true, playsInline: true, poster: track.poster ?? undefined, className: "aspect-video w-full bg-black" } : {})}
      onDurationChange={(event) => setDuration(event.currentTarget.duration)}
      onTimeUpdate={(event) => {
        const now = event.currentTarget.currentTime;
        setTime(now);
        if (!event.currentTarget.paused && Math.abs(now - lastSaved.current) >= 10) save(event.currentTarget);
      }}
      onPlay={() => {
        touched.current = true;
        setPlaying(true);
      }}
      onSeeked={() => {
        touched.current = true;
      }}
      onPause={(event) => {
        setPlaying(false);
        save(event.currentTarget);
      }}
      onEnded={(event) => {
        setPlaying(false);
        save(event.currentTarget);
      }}
    />
  );

  return (
    <div className="card overflow-hidden p-0" data-resource={track.id}>
      {kind === "video" && media}
      <div className="space-y-2 p-3">
      {tracks.length > 1 ? (
        <select
          value={track.id}
          onChange={(event) => {
            save();
            touched.current = false;
            setTrackId(event.target.value);
            setTime(0);
            setPlaying(false);
            setResumedAt(null);
          }}
          className="input min-h-9 text-sm"
          aria-label={t(kind === "video" ? "watch" : "listen")}
        >
          {tracks.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      ) : (
        <p className="flex items-center gap-2 truncate text-sm font-medium" dir="auto">
          <Icon name={kind === "video" ? "play" : "audio"} className="size-4 text-muted" />
          {track.label}
        </p>
      )}

      {kind === "audio" && media}

      {kind === "audio" && (
        <div dir="ltr" className="flex items-center gap-2">
          <span className="w-12 text-xs tabular-nums text-muted">{clock(time)}</span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={1}
            value={Math.min(time, duration || 0)}
            onChange={(event) => {
              const value = Number(event.target.value);
              setTime(value);
              if (element.current) element.current.currentTime = value;
            }}
            aria-label={track.label}
            className="h-11 min-w-0 flex-1 accent-[var(--accent)]"
          />
          <span className="w-12 text-end text-xs tabular-nums text-muted">{clock(duration)}</span>
        </div>
      )}

      {resumedAt !== null && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-accent" data-resumed={Math.round(resumedAt)}>
          <span>{t("continueFrom", { time: clock(resumedAt) })}</span>
          <button
            type="button"
            className="underline"
            onClick={() => {
              if (element.current) element.current.currentTime = 0;
              setResumedAt(null);
            }}
          >
            {t("startOver")}
          </button>
        </p>
      )}

      <div dir="ltr" className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
        <button type="button" className="btn px-3 text-xs" onClick={() => skip(-10)} aria-label={t("back10")}>−10</button>
        {kind === "audio" && (
          <button
            type="button"
            className="btn btn-primary w-16"
            onClick={() => (element.current?.paused ? void element.current.play() : element.current?.pause())}
            aria-label={playing ? t("pause") : t("play")}
          >
            <Icon name={playing ? "pause" : "play"} />
          </button>
        )}
        <button type="button" className="btn px-3 text-xs" onClick={() => skip(10)} aria-label={t("forward10")}>+10</button>
        <button
          type="button"
          className="btn w-14 px-1 tabular-nums"
          onClick={() => changeSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1)}
          aria-label={t("speed")}
          title={t("speed")}
        >
          {speed}×
        </button>
        {kind === "video" && (
          <button type="button" className="btn px-3" onClick={fullscreen} aria-label={t("fullscreen")} title={t("fullscreen")}>
            <Icon name="fullscreen" className="size-4" />
          </button>
        )}
        <button type="button" className="btn gap-1.5 px-2.5 text-xs" onClick={() => requestNote({ resourceId: track.id, timeSec: element.current?.currentTime ?? 0 })}>
          <Icon name="note" className="size-4" />
          <span dir="auto">{t("addNote")}</span>
        </button>
      </div>

      {track.optimizing != null && <p className="muted">{t("optimizing", { pct: track.optimizing })}</p>}
      {offline && track.optimizing == null && track.size > 0 && (
        <SaveOffline
          key={track.fileId}
          target={{ ...offline, fileId: track.fileId, kind, mime: track.mime, size: track.size, label: track.label }}
        />
      )}
      </div>
    </div>
  );
}
