"use client";

// A tiny link between the players / document viewers on a lecture page and the notes panel:
// the panel asks "where are you now?" and "go there", without the components knowing each other.

export type Anchor = { resourceId: string; timeSec?: number | null; page?: number | null };

type MediaApi = { getTime: () => number; seek: (seconds: number) => void };
type DocumentApi = { getPage: () => number; goTo: (page: number) => void };

const media = new Map<string, MediaApi>();
const documents = new Map<string, DocumentApi>();

export function registerMedia(resourceId: string, api: MediaApi): () => void {
  media.set(resourceId, api);
  return () => {
    if (media.get(resourceId) === api) media.delete(resourceId);
  };
}

export function registerDocument(resourceId: string, api: DocumentApi): () => void {
  documents.set(resourceId, api);
  return () => {
    if (documents.get(resourceId) === api) documents.delete(resourceId);
  };
}

/** Moves the player or document to the note's moment and brings it into view. */
export function jumpTo(anchor: Anchor): void {
  if (anchor.timeSec != null) media.get(anchor.resourceId)?.seek(anchor.timeSec);
  else if (anchor.page != null) {
    // A collapsed document opens first (see DocumentCard), then turns to the page.
    window.dispatchEvent(new CustomEvent("sh:open-document", { detail: anchor }));
    documents.get(anchor.resourceId)?.goTo(anchor.page);
  }
  document.querySelector(`[data-resource="${CSS.escape(anchor.resourceId)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

const POSTS_EVENT = "sh:posts-changed";

/** Tells the discussion on this page that posts changed elsewhere (e.g. a note was shared). */
export function postsChanged(): void {
  window.dispatchEvent(new Event(POSTS_EVENT));
}

export function onPostsChanged(handler: () => void): () => void {
  window.addEventListener(POSTS_EVENT, handler);
  return () => window.removeEventListener(POSTS_EVENT, handler);
}

const NOTE_EVENT = "sh:note";

/** Called by a player or viewer when its "Add note" button is pressed. */
export function requestNote(anchor: Anchor): void {
  window.dispatchEvent(new CustomEvent(NOTE_EVENT, { detail: anchor }));
}

export function onNoteRequest(handler: (anchor: Anchor) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<Anchor>).detail);
  window.addEventListener(NOTE_EVENT, listener);
  return () => window.removeEventListener(NOTE_EVENT, listener);
}

export function onOpenDocument(handler: (anchor: Anchor) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<Anchor>).detail);
  window.addEventListener("sh:open-document", listener);
  return () => window.removeEventListener("sh:open-document", listener);
}
