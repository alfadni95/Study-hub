"use client";

import { Suspense, useDeferredValue, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Document, Page, pdfjs } from "react-pdf";
import { saveDocumentPage } from "@/lib/actions/study";
import type { SlideNote } from "@/lib/pack";
import { Icon } from "./Icon";
import { SlideNotesPanel } from "./pack/SlideNotesPanel";
import { bringIntoView, registerDocument, requestNote } from "./studyBus";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
/** «ترجمة وشرح» is open until the student closes it on this device (storage may be blocked: then it starts open). */
const NOTES_KEY = "slideNotesOpen";
function readNotesOpen() {
  try {
    return window.localStorage.getItem(NOTES_KEY) !== "0";
  } catch {
    return true;
  }
}
function writeNotesOpen(open: boolean) {
  try {
    window.localStorage.setItem(NOTES_KEY, open ? "1" : "0");
  } catch {
    // Blocked storage: the panel still opens and closes, it is just not remembered.
  }
}

/** Height of the controls under a full-screen slide. */
const BAR = 68;

const OPTIONS = { cMapUrl: "/pdfjs/cmaps/", standardFontDataUrl: "/pdfjs/standard_fonts/", wasmUrl: "/pdfjs/wasm/" };

/** One page at a time, fitted to the screen width. Remembers the page per student. */
/** `notes={false}` hides the "add note" button (course files have no notes panel). */
/** `remember={false}` never saves the page (homework attachments are not lecture documents). */
/** `slideNotes` adds «ترجمة وشرح»: each page's Arabic translation and explanation, under the slide. */
export default function PdfViewer({
  fileUrl,
  resourceId,
  initialPage = 1,
  notes = true,
  remember = true,
  slideNotes,
}: {
  fileUrl: string;
  resourceId: string;
  initialPage?: number;
  notes?: boolean;
  remember?: boolean;
  slideNotes?: { lectureId: string; slides: SlideNote[] };
}) {
  const t = useTranslations("lecture");
  const tp = useTranslations("pack");
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  // Full screen: the slide with its controls. A page is then as wide as the screen's height allows.
  const [full, setFull] = useState(false);
  const [ratio, setRatio] = useState(16 / 9);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(initialPage);
  // react-pdf (v11) suspends while a page loads. Rendering the new page as a deferred value keeps the
  // current one on screen until the next is ready; otherwise React hides the whole viewer meanwhile
  // and the lecture page jumps.
  const shownPage = useDeferredValue(page);
  const [failed, setFailed] = useState(false);
  // The viewer runs in the browser only (no server render), so storage can be read on the first render.
  const [notesOpen, setNotesOpen] = useState(() => Boolean(slideNotes) && readNotesOpen());
  // Share of the file received (0–1), or null before the size is known.
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // In a tab that is not open the width is 0: keep the slide as it is instead of dropping the document.
    const observer = new ResizeObserver(() => element.clientWidth > 0 && setWidth(Math.floor(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Save the position a moment after the student settles on a page.
  const savedPage = useRef(initialPage);
  useEffect(() => {
    if (!remember || pages === 0 || page === savedPage.current) return;
    const timer = setTimeout(() => {
      savedPage.current = page;
      void saveDocumentPage(resourceId, page);
    }, 800);
    return () => clearTimeout(timer);
  }, [page, pages, resourceId, remember]);

  // Let the notes panel read the current page and turn to a note's page.
  const pageRef = useRef(page);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  useEffect(() => registerDocument(resourceId, { getPage: () => pageRef.current, goTo: (target) => setPage(Math.max(1, target)) }), [resourceId]);

  const go = (target: number) => setPage(Math.min(Math.max(1, target), pages || 1));
  const pageWidth = full ? Math.min(width, Math.floor((window.innerHeight - BAR) * ratio)) : width;

  return (
    <div>
      <div
        ref={frame}
        className={full ? "flex h-full flex-col bg-bg" : ""}
        onKeyDown={(event) => {
          // Slides read left to right in both languages.
          if (!full || (event.target as HTMLElement).tagName === "INPUT") return;
          if (event.key === "ArrowRight") go(page + 1);
          else if (event.key === "ArrowLeft") go(page - 1);
        }}
      >
        <div
          ref={box}
          dir="ltr"
          data-slide
          className={`overflow-hidden ${full ? "flex min-h-0 flex-1 items-center justify-center" : "border-y border-line bg-white"}`}
          style={full ? undefined : { minHeight: width ? Math.round(width * 0.56) : 200 }}
          onTouchStart={(event) => (touchX.current = event.touches[0].clientX)}
          onTouchEnd={(event) => {
            if (touchX.current === null) return;
            const moved = event.changedTouches[0].clientX - touchX.current;
            touchX.current = null;
            if (Math.abs(moved) > 60) go(page + (moved < 0 ? 1 : -1));
          }}
        >
          {failed ? (
            <p role="alert" className="p-4 text-sm text-danger">{t("pdfError")}</p>
          ) : (
            width > 0 && (
              // Our own boundary, so the first load shows progress in the box instead of hiding the viewer.
              <Suspense fallback={<Loading progress={progress} />}>
              <Document
                file={fileUrl}
                options={OPTIONS}
                loading={<Loading progress={progress} />}
                onLoadProgress={({ loaded, total }) => setProgress(total > 0 ? Math.min(loaded / total, 1) : null)}
                onLoadSuccess={(doc) => {
                  setPages(doc.numPages);
                  setPage((current) => Math.min(current, doc.numPages));
                }}
                onLoadError={() => setFailed(true)}
              >
                <Page
                  pageNumber={Math.min(shownPage, pages || shownPage)}
                  width={pageWidth}
                  onLoadSuccess={({ originalWidth, originalHeight }) => setRatio(originalWidth / originalHeight)}
                  devicePixelRatio={Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio, 2)}
                  renderTextLayer={false}
                  renderAnnotationLayer={false}
                  loading={null}
                />
              </Document>
              </Suspense>
            )
          )}
        </div>
        {pages > 0 && (
          <div dir="ltr" className="flex flex-wrap items-center justify-center gap-2 p-2.5">
            <button type="button" className="btn px-3" disabled={page <= 1} onClick={() => go(page - 1)} aria-label={t("prevPage")}>
              <Icon name="chevron" className="size-5 rotate-180" />
            </button>
            <label className="flex items-center gap-2 text-sm">
              <span className="sr-only">{t("pageLabel")}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={pages}
                value={page}
                onChange={(event) => go(Number(event.target.value) || 1)}
                className="input w-16 px-1 text-center"
              />
              <span className="muted">/ {pages}</span>
            </label>
            <button type="button" className="btn px-3" disabled={page >= pages} onClick={() => go(page + 1)} aria-label={t("nextPage")}>
              <Icon name="chevron" className="size-5" />
            </button>
            {document.fullscreenEnabled && (
              <button
                type="button"
                className="btn px-3"
                onClick={() => void (full ? document.exitFullscreen() : frame.current?.requestFullscreen())}
                aria-label={full ? t("exitFullscreen") : t("fullscreen")}
                title={full ? t("exitFullscreen") : t("fullscreen")}
                data-fullscreen
              >
                <Icon name={full ? "close" : "fullscreen"} className="size-5" />
              </button>
            )}
            {notes && !full && (
              <button type="button" className="btn px-3 text-xs" onClick={() => requestNote({ resourceId, page })} data-add-note>
                <Icon name="note" className="size-4" />
                <span dir="auto">{t("addNote")}</span>
              </button>
            )}
            {slideNotes && !full && (
              <button
                type="button"
                className={`btn px-3 text-xs ${notesOpen ? "btn-primary" : ""}`}
                aria-expanded={notesOpen}
                onClick={() => {
                  setNotesOpen(!notesOpen);
                  writeNotesOpen(!notesOpen);
                }}
                data-slide-notes-toggle
              >
                <Icon name="globe" className="size-4" />
                <span dir="auto">{tp("slideNotes")}</span>
              </button>
            )}
          </div>
        )}
      </div>
      {slideNotes && notesOpen && pages > 0 && (
        <SlideNotesPanel
          lectureId={slideNotes.lectureId}
          slides={slideNotes.slides}
          page={page}
          pages={pages}
          onGo={(target) => {
            go(target);
            // Its buttons are under the text: bring the new slide back into view.
            if (box.current) bringIntoView(box.current);
          }}
        />
      )}
    </div>
  );
}

/** Shown in the slide box until the first page is ready. */
function Loading({ progress }: { progress: number | null }) {
  const t = useTranslations("lecture");
  const pct = progress === null ? null : Math.round(progress * 100);
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 p-6 text-sm text-neutral-600" data-loading-slides>
      <span dir="auto">{pct === null ? t("loadingSlides") : t("loadingSlidesPct", { pct })}</span>
      <span className="h-1.5 w-40 overflow-hidden rounded-full bg-neutral-200">
        <span
          className={`block h-full rounded-full bg-neutral-800 ${pct === null ? "w-1/3 animate-pulse" : "transition-[width]"}`}
          style={pct === null ? undefined : { width: `${Math.max(pct, 4)}%` }}
        />
      </span>
    </div>
  );
}
