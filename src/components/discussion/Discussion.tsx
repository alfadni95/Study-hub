"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { acceptReply, createPost, deletePost, pinPost, pollPosts, type PostDTO, updatePost } from "@/lib/actions/discussion";
import { POST_IMAGE_MAX_BYTES } from "@/lib/postLimits";
import type { ActionState } from "@/lib/actions/helpers";
import { clock } from "@/lib/clock";
import { Icon } from "../Icon";
import { jumpTo, onPostsChanged, postsSeen } from "../studyBus";
import { PostText } from "./PostText";

const POLL_MS = 60_000;
type Where = { mediaId: string | null; documentId: string | null };

/**
 * The lecture's discussion: new post, list, replies. While the posts are on screen they count as read,
 * and are refreshed on focus and every minute; in a closed tab or further down the page they are not.
 */
export function Discussion({ lectureId, initial, mediaId, documentId }: { lectureId: string; initial: PostDTO[] } & Where) {
  const t = useTranslations("discussion");
  const [posts, setPosts] = useState(initial);
  const list = useRef<HTMLUListElement>(null);
  const onScreen = useRef(false);
  const refresh = useCallback(async () => {
    const seen = onScreen.current && document.visibilityState === "visible";
    const fresh = await pollPosts(lectureId, seen).catch(() => null);
    if (!fresh) return;
    setPosts(fresh);
    if (seen) postsSeen();
  }, [lectureId]);

  useEffect(() => {
    const look = () => {
      if (onScreen.current && document.visibilityState === "visible") void refresh();
    };
    const observer = new IntersectionObserver(([entry]) => {
      const appeared = entry.isIntersecting && !onScreen.current;
      onScreen.current = entry.isIntersecting;
      if (appeared) look();
    });
    if (list.current) observer.observe(list.current);
    const timer = window.setInterval(look, POLL_MS);
    window.addEventListener("focus", look);
    const stop = onPostsChanged(() => void refresh());
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      window.removeEventListener("focus", look);
      stop();
    };
  }, [refresh]);

  return (
    <div className="space-y-5">
      <Composer lectureId={lectureId} onDone={refresh} />
      {posts.length === 0 && <p className="muted">{t("empty")}</p>}
      {/* At least a line high even when empty, so that it can be seen to be on screen. */}
      <ul ref={list} className="min-h-px">
        {posts.map((post) => (
          <li key={post.id} className="space-y-3 border-t border-line py-4" data-post={post.id}>
            <PostBody post={post} where={{ mediaId, documentId }} onChange={refresh} isTop />
            {post.replies.length > 0 && (
              <ul className="space-y-2 border-s-2 border-line ps-3">
                {post.replies.map((reply) => (
                  <li key={reply.id} data-reply={reply.id} className={`rounded-xl p-2 ${post.acceptedReplyId === reply.id ? "bg-ok-soft" : ""}`}>
                    {post.acceptedReplyId === reply.id && (
                      <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-ok" data-answer>
                        <Icon name="check" className="size-4" /> {t("answer")}
                      </p>
                    )}
                    <PostBody post={reply} where={{ mediaId, documentId }} onChange={refresh} accepted={post.acceptedReplyId === reply.id} />
                  </li>
                ))}
              </ul>
            )}
            <ReplyBox lectureId={lectureId} parentId={post.id} onDone={refresh} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function useAction() {
  const t = useTranslations();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const runAction = (action: () => Promise<ActionState>, after: () => void | Promise<void>) =>
    start(async () => {
      setError(undefined);
      // A request the server refuses before the action runs (e.g. a body over the size limit)
      // rejects instead of returning an error: show a message rather than breaking the page.
      const result = await action().catch((): ActionState => ({ error: "generic" }));
      if (result.error) setError(t(`errors.${result.error}`));
      else await after();
    });
  return { pending, error, runAction };
}

function Composer({ lectureId, onDone }: { lectureId: string; onDone: () => Promise<void> }) {
  const t = useTranslations("discussion");
  const form = useRef<HTMLFormElement>(null);
  const [text, setText] = useState("");
  const [imageName, setImageName] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string>();
  const tErrors = useTranslations("errors");
  const { pending, error, runAction } = useAction();
  return (
    <form
      ref={form}
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        runAction(() => createPost(data), async () => {
          form.current?.reset();
          setText("");
          setImageName(null);
          await onDone();
        });
      }}
    >
      <input type="hidden" name="lectureId" value={lectureId} />
      <textarea
        name="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={3}
        maxLength={5000}
        dir={text ? "auto" : undefined} // empty: the hint reads in the site's direction
        required
        placeholder={t("placeholder")}
        aria-label={t("newPost")}
        className="input"
      />
      <p className="muted text-xs">{t("formatHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="chip min-h-11 cursor-pointer">
          <input type="checkbox" name="isQuestion" className="size-4" />
          {t("isQuestion")}
        </label>
        <label className="chip min-h-11 cursor-pointer">
          <Icon name="image" className="size-4" />
          <span className="max-w-40 truncate">{imageName ?? t("addImage")}</span>
          <input
            type="file"
            name="image"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Checked here too: a photo over the limit would otherwise be sent only to be refused.
              if (file && file.size > POST_IMAGE_MAX_BYTES) {
                event.target.value = "";
                setImageName(null);
                setImageError(tErrors("imageTooLarge"));
                return;
              }
              setImageError(undefined);
              setImageName(file?.name ?? null);
            }}
          />
        </label>
        <button type="submit" disabled={pending || !text.trim()} className="btn btn-primary ms-auto">
          {pending ? t("posting") : t("post")}
        </button>
      </div>
      {(imageError ?? error) && <p role="alert" className="text-sm text-danger">{imageError ?? error}</p>}
    </form>
  );
}

function ReplyBox({ lectureId, parentId, onDone }: { lectureId: string; parentId: string; onDone: () => Promise<void> }) {
  const t = useTranslations("discussion");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const { pending, error, runAction } = useAction();
  if (!open) {
    return (
      <button type="button" className="btn btn-ghost min-h-9 px-2 text-sm" onClick={() => setOpen(true)}>
        <Icon name="reply" className="size-4" flip /> {t("reply")}
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData();
        data.set("lectureId", lectureId);
        data.set("parentId", parentId);
        data.set("text", text);
        runAction(() => createPost(data), async () => {
          setText("");
          setOpen(false);
          await onDone();
        });
      }}
    >
      <textarea value={text} onChange={(event) => setText(event.target.value)} rows={2} maxLength={5000} dir="auto" required aria-label={t("reply")} className="input text-sm" autoFocus />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !text.trim()} className="btn btn-primary min-h-9 text-sm">{t("send")}</button>
        <button type="button" className="btn btn-ghost min-h-9 text-sm" onClick={() => setOpen(false)}>{t("cancel")}</button>
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </form>
  );
}

function PostBody({ post, where, onChange, isTop = false, accepted = false }: { post: PostDTO; where: Where; onChange: () => Promise<void>; isTop?: boolean; accepted?: boolean }) {
  const t = useTranslations("discussion");
  const [editing, setEditing] = useState<string | null>(null);
  const { pending, error, runAction } = useAction();
  const anchorLabel = post.anchor ? (post.anchor.timeSec != null ? clock(post.anchor.timeSec) : post.anchor.page != null ? t("page", { page: post.anchor.page }) : null) : null;
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold" dir="auto">{post.author}</span>
        <span className="muted text-xs">{post.when}{post.edited && ` · ${t("edited")}`}</span>
        {post.pinned && <span className="badge bg-accent-soft text-accent" data-pinned><Icon name="pin" className="size-3" /> {t("pinned")}</span>}
        {post.isQuestion && <span className="badge bg-warn-soft text-warn">{post.acceptedReplyId ? t("answered") : t("question")}</span>}
      </p>
      {anchorLabel && post.anchor && (
        <button type="button" className="chip min-h-9 text-sm" dir="ltr" data-anchor={anchorLabel} onClick={() => jumpTo(post.anchor!)}>
          <Icon name={post.anchor.timeSec != null ? "play" : "doc"} className="size-4" /> {anchorLabel}
        </button>
      )}
      {editing === null ? (
        <PostText text={post.text} mediaId={where.mediaId} documentId={where.documentId} />
      ) : (
        <div className="space-y-2">
          <textarea value={editing} onChange={(event) => setEditing(event.target.value)} rows={3} maxLength={5000} dir="auto" className="input" aria-label={t("edit")} />
          <div className="flex gap-2">
            <button type="button" disabled={pending || !editing.trim()} className="btn btn-primary min-h-9 text-sm" onClick={() => runAction(() => updatePost(post.id, editing), async () => { setEditing(null); await onChange(); })}>{t("save")}</button>
            <button type="button" className="btn btn-ghost min-h-9 text-sm" onClick={() => setEditing(null)}>{t("cancel")}</button>
          </div>
        </div>
      )}
      {post.imageUrl && (
        <a href={post.imageUrl} target="_blank" rel="noopener" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
          <img src={post.imageUrl} alt={t("image")} loading="lazy" className="max-h-80 rounded-xl border border-line object-contain" />
        </a>
      )}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {post.canAccept && (
          <button type="button" disabled={pending} className="btn btn-ghost min-h-9 px-2 text-xs" onClick={() => runAction(() => acceptReply(post.id), onChange)}>
            <Icon name="check" className="size-4" /> {accepted ? t("unaccept") : t("accept")}
          </button>
        )}
        {post.canEdit && editing === null && (
          <button type="button" className="btn btn-ghost min-h-9 px-2 text-xs" onClick={() => setEditing(post.text)}>{t("edit")}</button>
        )}
        {post.canModerate && isTop && (
          <PinButton post={post} pending={pending} run={() => runAction(() => pinPost(post.id, !post.pinned), onChange)} />
        )}
        {(post.canEdit || post.canModerate) && (
          <button
            type="button"
            disabled={pending}
            className="btn btn-ghost min-h-9 px-2 text-xs text-danger"
            onClick={() => window.confirm(t("confirmDelete")) && runAction(() => deletePost(post.id), onChange)}
          >
            <Icon name="trash" className="size-4" /> {t("delete")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function PinButton({ post, pending, run }: { post: PostDTO; pending: boolean; run: () => void }) {
  const t = useTranslations("discussion");
  return (
    <button type="button" disabled={pending} className="btn btn-ghost min-h-9 px-2 text-xs" data-pin onClick={run}>
      <Icon name="pin" className="size-4" /> {post.pinned ? t("unpin") : t("pin")}
    </button>
  );
}
