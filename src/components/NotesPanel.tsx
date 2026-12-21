"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { shareNote } from "@/lib/actions/discussion";
import { addNote, deleteNote, updateNote } from "@/lib/actions/study";
import { clock } from "@/lib/clock";
import { Icon } from "./Icon";
import { type Anchor, bringIntoView, jumpTo, onNoteRequest, postsChanged, reveal } from "./studyBus";

export type NoteItem = {
  id: string;
  text: string;
  /** Rendered on the server (maths included). */
  html: React.ReactNode;
  resourceId: string | null;
  resourceLabel: string | null;
  timeSec: number | null;
  page: number | null;
};

/** The student's private notes for this lecture. Tapping a note's time or page jumps there. */
export function NotesPanel({ lectureId, notes }: { lectureId: string; notes: NoteItem[] }) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState("");
  const [anchor, setAnchor] = useState<(Anchor & { label?: string }) | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState<string>();
  const [shared, setShared] = useState<string[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);

  // "Add note" on a player or document: remember the moment and bring the box into view.
  useEffect(
    () =>
      onNoteRequest((requested) => {
        setAnchor(requested);
        if (!box.current) return;
        reveal(box.current);
        bringIntoView(box.current);
        box.current.focus({ preventScroll: true });
      }),
    [],
  );

  const where = (item: { timeSec?: number | null; page?: number | null }) =>
    item.timeSec != null ? clock(item.timeSec) : item.page != null ? t("notes.page", { page: item.page }) : null;

  const submit = (work: () => Promise<{ error?: string }>, after: () => void) =>
    startTransition(async () => {
      const result = await work();
      if (result.error) return setError(result.error);
      setError(undefined);
      after();
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          submit(
            () => addNote({ lectureId, resourceId: anchor?.resourceId ?? null, timeSec: anchor?.timeSec ?? null, page: anchor?.page ?? null, text: draft }),
            () => {
              setDraft("");
              setAnchor(null);
            },
          );
        }}
      >
        <div className="flex items-center gap-2 text-sm">
          <span className={`badge ${anchor ? "" : "bg-bg text-muted"}`} data-anchor={anchor ? (where(anchor) ?? "") : ""}>
            {anchor ? t("notes.noteAt", { where: where(anchor) ?? "" }) : t("notes.general")}
          </span>
          {anchor && (
            <button type="button" className="text-muted underline" onClick={() => setAnchor(null)}>
              {t("common.cancel")}
            </button>
          )}
        </div>
        <textarea
          ref={box}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          maxLength={5000}
          dir={draft ? "auto" : undefined} // empty: the hint reads in the site's direction
          placeholder={t("notes.placeholder")}
          aria-label={t("lecture.addNote")}
          className="input"
        />
        <button type="submit" disabled={pending || !draft.trim()} className="btn btn-primary">
          {t("common.save")}
        </button>
      </form>
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t(`errors.${error}`)}</p>}

      {notes.length === 0 ? (
        <p className="muted">{t("notes.empty")}</p>
      ) : (
        <ul className="rows">
          {notes.map((note) => (
            <li key={note.id} className="space-y-1 py-3" data-note={note.id}>
              {editing?.id === note.id ? (
                <div className="space-y-2">
                  <textarea
                    value={editing.text}
                    onChange={(event) => setEditing({ id: note.id, text: event.target.value })}
                    rows={3}
                    maxLength={5000}
                    dir="auto"
                    aria-label={t("common.edit")}
                    className="input"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending || !editing.text.trim()}
                      className="btn btn-primary"
                      onClick={() => submit(() => updateNote(note.id, editing.text, lectureId), () => setEditing(null))}
                    >
                      {t("common.save")}
                    </button>
                    <button type="button" className="btn" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1">
                    {note.resourceId && where(note) ? (
                      <button
                        type="button"
                        className="chip chip-on min-h-9 tabular-nums"
                        title={t("notes.jump")}
                        onClick={() => jumpTo({ resourceId: note.resourceId!, timeSec: note.timeSec, page: note.page })}
                      >
                        <Icon name={note.timeSec != null ? "play" : "doc"} className="size-3.5" />
                        <span dir="ltr">{where(note)}</span>
                      </button>
                    ) : null}
                    {note.resourceLabel && <span className="muted min-w-0 flex-1 truncate" dir="auto">{note.resourceLabel}</span>}
                    <span className="ms-auto flex shrink-0">
                      {shared.includes(note.id) ? (
                        <span className="flex items-center px-2 text-xs text-ok" role="status"><Icon name="check" className="size-4" /> {t("notes.shared")}</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost min-h-9 px-2"
                          aria-label={t("notes.share")}
                          title={t("notes.share")}
                          data-share={note.id}
                          onClick={() => submit(() => shareNote(note.id), () => { setShared((ids) => [...ids, note.id]); postsChanged(); })}
                        >
                          <Icon name="share" className="size-4" />
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost min-h-9 px-2" aria-label={t("common.edit")} onClick={() => setEditing({ id: note.id, text: note.text })}>
                        <Icon name="note" className="size-4" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost min-h-9 px-2 text-danger"
                        aria-label={t("common.delete")}
                        onClick={() => window.confirm(t("common.confirmDelete")) && submit(() => deleteNote(note.id, lectureId), () => undefined)}
                      >
                        <Icon name="trash" className="size-4" />
                      </button>
                    </span>
                  </div>
                  <div className="text-sm">{note.html}</div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <a href={`/api/notes/export?lectureId=${lectureId}`} className="btn btn-ghost -ms-4">
        <Icon name="download" className="size-4" />
        {t("notes.export")}
      </a>
    </div>
  );
}
