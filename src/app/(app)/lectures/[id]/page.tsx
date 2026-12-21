import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { MathText } from "@/components/Math";
import { MediaPlayer } from "@/components/MediaPlayer";
import { NotesPanel } from "@/components/NotesPanel";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Discussion } from "@/components/discussion/Discussion";
import { DocumentCard, type DocumentItem } from "@/components/DocumentCard";
import { Icon } from "@/components/Icon";
import { LectureHomework } from "@/components/LectureHomework";
import { type LectureTab, LectureTabs, PartLink } from "@/components/LectureTabs";
import { AiLabel } from "@/components/pack/AiLabel";
import { BoardFrame } from "@/components/pack/BoardFrame";
import { FlashcardPlayer } from "@/components/pack/FlashcardPlayer";
import { type ContentLang, LanguageSwitch } from "@/components/pack/LanguageSwitch";
import { QuizPlayer } from "@/components/pack/QuizPlayer";
import { type Part, ReportButton } from "@/components/pack/ReportButton";
import { SummarySheet } from "@/components/pack/SummarySheet";
import { listPostsDTO } from "@/lib/actions/discussion";
import { toggleLectureDone } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { countdown, formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { shortTitle } from "@/lib/lectureTitle";
import { listAssignments } from "@/lib/services/assignments";
import { getLecture, listLectures } from "@/lib/services/content";
import { courseChannels } from "@/lib/services/courseCards";
import { unreadCounts } from "@/lib/services/discussion";
import { listNotes } from "@/lib/services/notes";
import { flashcardQueue, getPack, lastQuizAttempt } from "@/lib/services/packs";
import { mediaPositions } from "@/lib/services/study";

export default async function LecturePage({ params }: PageProps<"/lectures/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const lecture = await getLecture(id, user);
  if (!lecture) notFound();
  const t = await getTranslations();
  const locale = await getLocale();
  const siblings = await listLectures(lecture.courseId, user);
  const index = siblings.findIndex((l) => l.id === lecture.id);
  const previous = siblings[index - 1];
  const next = siblings[index + 1];
  const links = lecture.resources.filter((r) => r.kind === "LINK");
  const isDone = lecture.done.length > 0;
  const fileUrl = (fileId: string | null, download = false) => (fileId ? `/api/files/${fileId}${download ? "?download=1" : ""}` : null);
  const saved = await mediaPositions(user, lecture.id);
  const tracks = lecture.resources
    .filter((r) => r.kind === "AUDIO" && r.fileId)
    .map((r) => ({ id: r.id, label: r.label, src: fileUrl(r.fileId)!, position: saved[r.id]?.position, fileId: r.fileId!, size: Number(r.file?.size ?? 0), mime: r.file?.mime ?? "audio/mpeg" }));
  const offline = { userId: user.id, lectureId: lecture.id, courseId: lecture.courseId, lectureTitle: t("course.lectureN", { n: lecture.number }) + " · " + lecture.title, courseCode: lecture.course.code };
  const videos = lecture.resources.filter((r) => r.kind === "VIDEO");
  const pack = await getPack(user, lecture.id);
  const lastAttempt = pack?.quiz ? await lastQuizAttempt(user, lecture.id) : null;
  const dueIds = pack?.flashcards ? (await flashcardQueue(user, lecture.id)).due.map((card) => card.id) : [];
  // "See slide N" opens the first document of the lecture.
  const firstDocumentId = lecture.resources.find((r) => r.kind === "DOCUMENT" && r.pdfFileId)?.id ?? null;
  const notes = (await listNotes(user, lecture.id)).map((note) => ({
    id: note.id,
    text: note.text,
    html: <MathText text={note.text} />,
    resourceId: note.resourceId,
    resourceLabel: note.resource?.label ?? null,
    timeSec: note.timeSec,
    page: note.page,
  }));
  const documentRows = lecture.resources.filter((r) => r.kind === "DOCUMENT");
  const now = new Date();
  const homework = await listAssignments(user, { lectureId: lecture.id });
  // The overview and the general summary in the slides' language and, when the pack has a
  // translation, the other one; they open in the site's language when it is there.
  const translation = pack?.translation ?? null;
  const slidesLang: ContentLang | null = translation ? (translation.lang === "ar" ? "en" : "ar") : null;
  const siteLang: ContentLang = locale === "ar" ? "ar" : "en";
  /** Under every generated part: what it is, and how to report a mistake in it. */
  const foot = (part: Part, itemId?: string) => (
    <div className="flex flex-wrap items-center gap-x-4">
      <AiLabel />
      <ReportButton lectureId={lecture.id} part={part} itemId={itemId} />
    </div>
  );
  const overview = (objectives: string[] | null | undefined, summary: string | null | undefined, itemId?: string) => (
    <>
      {objectives && (
        <ol className="space-y-3">
          {objectives.map((objective, index) => (
            <li key={index} className="flex items-baseline gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-ch text-sm font-bold text-[#17162b]" aria-hidden="true">{index + 1}</span>
              <span className="min-w-0 flex-1"><MathText text={objective} /></span>
            </li>
          ))}
        </ol>
      )}
      {summary && <p data-summary><MathText text={summary} /></p>}
      {foot("SUMMARY", itemId)}
    </>
  );
  const sheet = (text: string, itemId?: string) => (
    <>
      <SummarySheet text={text} />
      {foot("GENERAL_SUMMARY", itemId)}
    </>
  );
  // `12:34` in a post moves the first recording (video, else audio); `p.14` the first document.
  const mediaId = (lecture.resources.find((r) => r.kind === "VIDEO") ?? lecture.resources.find((r) => r.kind === "AUDIO"))?.id ?? null;
  // The posts are not marked read here: that is when the student has them on screen (see Discussion).
  const posts = await listPostsDTO(lecture.id);
  const unread = (await unreadCounts(user, [lecture.id]))[lecture.id];
  const positions = await db.documentPosition.findMany({
    where: { userId: user.id, resourceId: { in: documentRows.map((r) => r.id) } },
  });
  const documents: DocumentItem[] = documentRows.map((r) => ({
    id: r.id,
    label: r.label,
    status: r.status,
    pdfUrl: fileUrl(r.pdfFileId),
    originalUrl: fileUrl(r.fileId, true),
    initialPage: positions.find((p) => p.resourceId === r.id)?.page ?? 1,
    fileId: r.pdfFileId,
    size: r.pdfFile ? Number(r.pdfFile.size) : null,
    // The slide notes belong to one document: the pages of another file would not match.
    ...(pack?.slideNotes?.resourceId === r.id ? { slideNotes: { lectureId: lecture.id, slides: pack.slideNotes.slides } } : {}),
  }));
  const channel = (await courseChannels())[lecture.courseId];
  const nextDue = homework.find((assignment) => !assignment.isDone);

  const material = (
    <>
      {videos.length > 0 && (
        <section id="watch" className="space-y-3">
          <h2 className="sr-only">{t("lecture.watch")}</h2>
          {videos.some((v) => v.status === "PROCESSING") && <AutoRefresh seconds={5} />}
          {videos.map((video) =>
            video.videoFileId ? (
              <MediaPlayer
                key={video.id}
                kind="video"
                initialSpeed={user.playbackSpeed}
                offline={offline}
                tracks={[
                  {
                    id: video.id,
                    label: video.label,
                    src: fileUrl(video.videoFileId)!,
                    fileId: video.videoFileId!,
                    size: Number(video.videoFile?.size ?? 0),
                    mime: video.videoFile?.mime ?? "video/mp4",
                    poster: fileUrl(video.posterFileId),
                    position: saved[video.id]?.position,
                    optimizing: video.status === "PROCESSING" ? (video.progress ?? 0) : null,
                  },
                ]}
              />
            ) : (
              <div key={video.id} className="card space-y-2" data-video-status={video.status}>
                <p className="flex items-center gap-2 font-medium" dir="auto">
                  <Icon name="video" className="size-5 text-muted" />
                  {video.label}
                </p>
                {video.status === "FAILED" ? (
                  <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t("lecture.videoFailed")}</p>
                ) : (
                  <>
                    <p className="muted">{t("lecture.videoProcessing", { pct: video.progress ?? 0 })}</p>
                    <div className="h-2 overflow-hidden rounded-full bg-line">
                      <div className="h-full bg-accent transition-all" style={{ width: `${video.progress ?? 0}%` }} />
                    </div>
                  </>
                )}
              </div>
            ),
          )}
        </section>
      )}

      {tracks.length > 0 && (
        // Without a recording to watch, the audio stays at hand while reading: under the tab strip on a phone.
        <section id="listen" className={documents.length > 0 && videos.length === 0 ? "sticky top-[3.75rem] z-[5] xl:top-0" : ""}>
          <h2 className="sr-only">{t("lecture.listen")}</h2>
          <MediaPlayer kind="audio" tracks={tracks} initialSpeed={user.playbackSpeed} offline={offline} />
        </section>
      )}

      {documents.length > 0 && (
        <section id="slides" className="space-y-3">
          <h2 className="sr-only">{t("lecture.slides")}</h2>
          {documents.some((d) => d.status === "PROCESSING") && <AutoRefresh seconds={4} />}
          {documents.map((item, i) => (
            <DocumentCard key={item.id} item={item} defaultOpen={i === 0} offline={offline} />
          ))}
        </section>
      )}

      {links.length > 0 && (
        <section id="links" className="space-y-3">
          <h2 className="h2">{t("lecture.links")}</h2>
          <ul className="rows">
            {links.map((link) => (
              <li key={link.id}>
                <a href={link.url ?? "#"} target="_blank" rel="noopener noreferrer" className="flex min-h-14 items-center gap-3 underline-offset-4 hover:underline">
                  <Icon name="link" className="size-5 text-muted" />
                  <span className="min-w-0 flex-1 truncate" dir="auto">{link.label}</span>
                  <Icon name="external" className="size-4 text-muted" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );

  const learn = pack && (
    <>
      {(pack.objectives || pack.summary) && (
        <section id="pack-overview" className="space-y-4">
          <LanguageSwitch
            heading={<h2 className="h2">{t("lecture.overview")}</h2>}
            initial={siteLang}
            versions={[
              { lang: slidesLang, content: overview(pack.objectives, pack.summary) },
              ...(translation ? [{ lang: translation.lang, content: overview(translation.objectives, translation.summary, translation.lang) }] : []),
            ]}
          />
        </section>
      )}

      {pack.hasExplainer && (
        <section id="explainer">
          <BoardFrame lectureId={lecture.id} part="explainer" lead foot={foot("EXPLAINER")} />
        </section>
      )}

      {(pack.hasBoard || pack.hasMindmap) && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
          {pack.hasBoard && (
            <section id="board">
              <BoardFrame lectureId={lecture.id} foot={foot("BOARD")} />
            </section>
          )}
          {pack.hasMindmap && (
            <section id="mindmap">
              <BoardFrame lectureId={lecture.id} part="mindmap" foot={foot("MINDMAP")} />
            </section>
          )}
        </div>
      )}

      {pack.infographic && (
        <section id="infographic" className="space-y-3">
          <h2 className="h2">{t("pack.infographic")}</h2>
          {/* A tall portrait image: tapping opens it at full size, where a phone can zoom. */}
          <a href={`/api/files/${pack.infographic.fileId}`} target="_blank" rel="noopener" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a session, not a static asset */}
            <img
              src={`/api/files/${pack.infographic.fileId}`}
              alt={t("pack.infographicAlt", { title: lecture.title })}
              loading="lazy"
              className="mx-auto w-full max-w-xl rounded-2xl border border-line"
            />
          </a>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="muted">{t("pack.tapToZoom")}</p>
            <a href={`/api/files/${pack.infographic.fileId}?download=1`} className="btn btn-ghost px-3">
              <Icon name="download" className="size-4" />
              {t("pack.downloadImage")}
            </a>
          </div>
          {foot("INFOGRAPHIC")}
        </section>
      )}

      {pack.generalSummary && (
        <section id="general-summary" className="space-y-4">
          <LanguageSwitch
            heading={<h2 className="h2">{t("pack.generalSummary")}</h2>}
            initial={siteLang}
            versions={[
              { lang: slidesLang, content: sheet(pack.generalSummary) },
              ...(translation?.generalSummary ? [{ lang: translation.lang, content: sheet(translation.generalSummary, translation.lang) }] : []),
            ]}
          />
        </section>
      )}
    </>
  );

  const train = (
    <>
      {pack?.quiz && (
        <section id="quiz" className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="h2">{t("pack.quiz")}</h2>
            <AiLabel />
          </div>
          <QuizPlayer lectureId={lecture.id} items={pack.quiz} documentId={firstDocumentId} last={lastAttempt && { score: lastAttempt.score, total: lastAttempt.total }} />
        </section>
      )}

      {pack?.flashcards && (
        <section id="flashcards" className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="h2">{t("pack.flashcards")}</h2>
            <AiLabel />
          </div>
          <FlashcardPlayer lectureId={lecture.id} cards={pack.flashcards} dueIds={dueIds} documentId={firstDocumentId} />
        </section>
      )}

      {homework.length > 0 && <LectureHomework assignments={homework} now={now} offline={offline} />}
    </>
  );

  const talk = (
    <>
      {lecture.resources.length > 0 && (
        <section id="notes" className="space-y-4">
          <h2 className="h2">{t("lecture.notes")}</h2>
          <NotesPanel lectureId={lecture.id} notes={notes} />
        </section>
      )}

      <section id="discussion" className="space-y-4">
        <h2 className="h2">{t("discussion.title")}</h2>
        <Discussion lectureId={lecture.id} initial={posts} mediaId={mediaId} documentId={firstDocumentId} />
      </section>
    </>
  );

  // A tab with nothing in it does not appear.
  const learnable = pack && (pack.objectives || pack.summary || pack.hasExplainer || pack.hasBoard || pack.hasMindmap || pack.infographic || pack.generalSummary);
  const tabs: LectureTab[] = [
    ...(lecture.resources.length > 0 ? [{ key: "lecture" as const, label: t("lecture.tabs.lecture"), content: material }] : []),
    ...(learnable ? [{ key: "learn" as const, label: t("lecture.tabs.learn"), content: learn }] : []),
    ...(pack?.quiz || pack?.flashcards || homework.length > 0 ? [{ key: "train" as const, label: t("lecture.tabs.train"), content: train }] : []),
    { key: "talk", label: t("lecture.tabs.talk"), content: talk, unread },
  ];

  return (
    <div data-wide className="space-y-5">
      <section id="overview" className="field space-y-2 p-5" data-ch={channel}>
        <div className="-mt-2 flex items-center gap-1">
          <Link href={`/courses/${lecture.courseId}`} aria-label={t("common.back")} className="btn btn-ghost -ms-3 px-3">
            <Icon name="chevron" className="size-5 rotate-180" flip />
          </Link>
          <p className="min-w-0 flex-1">
            <bdi className="font-semibold">{lecture.course.code}</bdi> · {t("course.lectureN", { n: lecture.number })}
            {lecture.date && <> · {formatDate(lecture.date, locale)}</>}
          </p>
          {lecture.canManage && <Link href={`/manage/lectures/${lecture.id}`} className="btn btn-ghost px-3">{t("common.edit")}</Link>}
        </div>
        <div className="space-y-4 lg:flex lg:items-end lg:justify-between lg:gap-8 lg:space-y-0">
          <h1 className="font-title text-[1.75rem] leading-tight font-bold text-balance lg:text-4xl"><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></h1>
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <form action={toggleLectureDone}>
              <input type="hidden" name="lectureId" value={lecture.id} />
              <button type="submit" aria-pressed={isDone} className={`btn ${isDone ? "btn-primary" : ""}`}>
                {isDone && <Icon name="check" className="size-4" />}
                {isDone ? t("lecture.finished") : t("lecture.finish")}
              </button>
            </form>
            {homework.length > 0 && (
              <PartLink part="homework" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4">
                <Icon name="clipboard" />
                {t("lecture.homework")}: {nextDue ? countdown(nextDue.dueAt, now, locale) : t("common.done")}
              </PartLink>
            )}
            {!lecture.published && <span className="badge bg-warn-soft text-warn">{t("common.draft")}</span>}
          </div>
        </div>
      </section>

      {lecture.resources.length === 0 && !pack && <p className="muted">{t("lecture.empty")}</p>}

      <LectureTabs channel={channel} tabs={tabs} />

      <nav className="flex gap-2 border-t border-line pt-5">
        {previous ? (
          <Link href={`/lectures/${previous.id}`} className="btn min-w-0 flex-1 justify-start">
            <Icon name="chevron" className="size-4 rotate-180" flip />
            <span className="truncate">{t("lecture.prev")}</span>
          </Link>
        ) : <span className="flex-1" />}
        {next ? (
          <Link href={`/lectures/${next.id}`} className="btn min-w-0 flex-1 justify-end">
            <span className="truncate">{t("lecture.next")}</span>
            <Icon name="chevron" className="size-4" flip />
          </Link>
        ) : <span className="flex-1" />}
      </nav>
    </div>
  );
}
