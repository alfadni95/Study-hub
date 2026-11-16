"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "./Icon";

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SPEED_KEY = "sh_speed";

// The chosen speed lives in localStorage so it is kept between lectures on this device.
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function readSpeed(): number {
  try {
    const saved = Number(window.localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(saved) ? saved : 1;
  } catch {
    return 1;
  }
}
function writeSpeed(value: number) {
  try {
    window.localStorage.setItem(SPEED_KEY, String(value));
  } catch {
    // storage unavailable: the speed simply is not remembered
  }
  listeners.forEach((listener) => listener());
}

const clock = (seconds: number) => {
  if (!Number.isFinite(seconds)) return "0:00";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
};

export type Track = { id: string; label: string; src: string };

/** Compact audio player: play/pause, ±10 s, seek bar and a speed button (pitch stays natural). */
export function AudioPlayer({ tracks }: { tracks: Track[] }) {
  const t = useTranslations("lecture");
  const audio = useRef<HTMLAudioElement>(null);
  const [trackId, setTrackId] = useState(tracks[0]?.id);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const speed = useSyncExternalStore(subscribe, readSpeed, () => 1);
  const track = tracks.find((item) => item.id === trackId) ?? tracks[0];

  useEffect(() => {
    if (!audio.current) return;
    audio.current.preservesPitch = true;
    audio.current.playbackRate = speed;
  }, [speed, trackId]);

  if (!track) return null;
  const skip = (seconds: number) => {
    if (audio.current) audio.current.currentTime = Math.min(Math.max(0, audio.current.currentTime + seconds), duration || 0);
  };
  const nextSpeed = () => writeSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);

  return (
    <div className="card space-y-2 p-3 shadow-sm">
      <audio
        ref={audio}
        key={track.id}
        src={track.src}
        preload="metadata"
        onLoadedMetadata={(event) => {
          setDuration(event.currentTarget.duration);
          event.currentTarget.playbackRate = speed;
        }}
        onDurationChange={(event) => setDuration(event.currentTarget.duration)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      {tracks.length > 1 ? (
        <select value={track.id} onChange={(event) => { setTrackId(event.target.value); setTime(0); setPlaying(false); }} className="input min-h-9 text-sm" aria-label={t("listen")}>
          {tracks.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      ) : (
        <p className="flex items-center gap-2 truncate text-sm font-medium" dir="auto">
          <Icon name="audio" className="size-4 text-muted" />
          {track.label}
        </p>
      )}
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
            if (audio.current) audio.current.currentTime = value;
          }}
          aria-label={track.label}
          className="h-11 min-w-0 flex-1 accent-[var(--accent)]"
        />
        <span className="w-12 text-end text-xs tabular-nums text-muted">{clock(duration)}</span>
      </div>
      <div dir="ltr" className="flex items-center justify-center gap-2">
        <button type="button" className="btn px-3 text-xs" onClick={() => skip(-10)} aria-label={t("back10")}>−10</button>
        <button
          type="button"
          className="btn btn-primary w-16"
          onClick={() => (audio.current?.paused ? void audio.current.play() : audio.current?.pause())}
          aria-label={playing ? t("pause") : t("play")}
        >
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <button type="button" className="btn px-3 text-xs" onClick={() => skip(10)} aria-label={t("forward10")}>+10</button>
        <button type="button" className="btn w-16 px-2 tabular-nums" onClick={nextSpeed} aria-label={t("speed")} title={t("speed")}>
          {speed}×
        </button>
      </div>
    </div>
  );
}
