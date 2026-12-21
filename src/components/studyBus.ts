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
  const holder = document.querySelector(`[data-resource="${CSS.escape(anchor.resourceId)}"]`);
  if (holder) reveal(holder);
  if (anchor.timeSec != null) media.get(anchor.resourceId)?.seek(anchor.timeSec);
  else if (anchor.page != null) {
    // A collapsed document opens first (see DocumentCard), then turns to the page.
    window.dispatchEvent(new CustomEvent("sh:open-document", { detail: anchor }));
    documents.get(anchor.resourceId)?.goTo(anchor.page);
  }
  // The slide itself, not the whole card: with its explanation under it the card is taller than a phone.
  if (holder) requestAnimationFrame(() => bringIntoView(holder.querySelector("[data-slide]") ?? holder));
}

/** Room kept clear at the top (the tab strip) and at the bottom (the phone's tab bar). */
const EDGE = 72;

/**
 * Scrolls to an element only if it is not already on screen, and only the column it is in: on a wide
 * screen the lecture scrolls beside the question, which must stay where it is.
 */
export function bringIntoView(element: Element): void {
  const box = element.getBoundingClientRect();
  const pane = element.closest("[data-pane]");
  const column = pane && getComputedStyle(pane).overflowY === "auto" ? pane : null;
  const around = column?.getBoundingClientRect();
  const top = around ? Math.max(around.top, 0) : EDGE;
  const bottom = around ? Math.min(around.bottom, window.innerHeight) : window.innerHeight - EDGE;
  if (box.top >= top && box.bottom <= bottom) return;
  const by = box.top - top - Math.max(0, (bottom - top - box.height) / 2);
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  (column ?? window).scrollBy({ top: by, behavior });
}

const REVEAL_EVENT = "sh:reveal";

/** Opens the tab an element is in, if it is hidden (see LectureTabs). It is visible when this returns. */
export function reveal(element: Element): void {
  window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: element }));
}

export function onReveal(handler: (element: Element) => void): () => void {
  const listener = (event: Event) => handler((event as CustomEvent<Element>).detail);
  window.addEventListener(REVEAL_EVENT, listener);
  return () => window.removeEventListener(REVEAL_EVENT, listener);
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

const SEEN_EVENT = "sh:posts-seen";

/** The student has the discussion on screen: its posts are read. */
export function postsSeen(): void {
  window.dispatchEvent(new Event(SEEN_EVENT));
}

export function onPostsSeen(handler: () => void): () => void {
  window.addEventListener(SEEN_EVENT, handler);
  return () => window.removeEventListener(SEEN_EVENT, handler);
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
