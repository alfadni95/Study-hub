import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/ActionForm";
import { Icon } from "@/components/Icon";
import { PageTitle } from "@/components/PageTitle";
import { UploadField } from "@/components/UploadField";
import { VideoUploader } from "@/components/VideoUploader";
import { addLink, deleteLecture, deleteResource, mergeVideos, moveResource } from "@/lib/actions/manage";
import { removeInfographic, setPackPending } from "@/lib/actions/pack";
import { PastePartForm } from "@/components/pack/PastePartForm";
import { getPack, INFOGRAPHIC_MAX_BYTES, pastedParts } from "@/lib/services/packs";
import { requireUser } from "@/lib/auth";
import { toRiyadhLocalInput } from "@/lib/dates";
import { env } from "@/lib/env";
import { shortTitle } from "@/lib/lectureTitle";
import { getLecture } from "@/lib/services/content";
import { LectureForm } from "../../LectureForm";
import { AutoRefresh } from "@/components/AutoRefresh";

const KIND_ICON: Record<string, string> = { DOCUMENT: "doc", AUDIO: "audio", LINK: "link", VIDEO: "video" };

// The format shown under the quiz and flashcards boxes (the same one Claude Code uploads).
const EXAMPLES = {
  quiz: JSON.stringify(
    [{ question: "ما رتبة النظام إذا كان فيه ملفان على التوالي ومكثف واحد؟", options: ["1", "2", "3", "4"], answer: 1, explanation: "الملفان على التوالي يمر فيهما التيار نفسه، فمتغيرا الحالة: التيار وجهد المكثف.", difficulty: "medium", source: { page: 3 } }],
    null,
    2,
  ),
  flashcards: JSON.stringify([{ front: "متغير الحالة للملف L", back: "التيار $i_L$", source: { page: 2 } }], null, 2),
};

export default async function ManageLecturePage({ params }: PageProps<"/manage/lectures/[id]">) {
  const { id } = await params;
  const user = await requireUser();
  const lecture = await getLecture(id, user);
  if (!lecture || !lecture.canManage) notFound();
  const t = await getTranslations();
  const processing = lecture.resources.some((r) => r.status === "PROCESSING");
  const videos = lecture.resources.filter((r) => r.kind === "VIDEO");
  // A recording that came in parts can be joined once every part is ready.
  const canMerge = videos.length >= 2 && videos.every((v) => v.status === "READY" && v.videoFileId);
  const pasted = await pastedParts(user, lecture.id);
  const infographic = (await getPack(user, lecture.id))?.infographic ?? null;
  return (
    <div className="space-y-10">
      <div className="space-y-1">
        <PageTitle
          back={`/manage/courses/${lecture.courseId}`}
          actions={<Link href={`/lectures/${lecture.id}`} className="btn px-3">{t("manage.view")}</Link>}
        >
          {t("course.lectureN", { n: lecture.number })}
        </PageTitle>
        <p><bdi>{shortTitle(lecture.title, lecture.number)}</bdi></p>
      </div>

      <section className="space-y-4">
        <h2 className="h2">{t("manage.editLecture")}</h2>
        <LectureForm
          courseId={lecture.courseId}
          maxMb={env.MAX_UPLOAD_MB}
          lecture={{
            id: lecture.id,
            number: lecture.number,
            title: lecture.title,
            date: lecture.date ? toRiyadhLocalInput(lecture.date).slice(0, 10) : "",
            published: lecture.published,
          }}
        />
      </section>

      <section className="space-y-4">
        <h2 className="h2">{t("manage.resources")}</h2>
        {processing && <AutoRefresh seconds={4} />}
        {lecture.resources.length === 0 && <p className="muted">{t("common.none")}</p>}
        <ul className="rows empty:hidden">
          {lecture.resources.map((resource, index) => (
            <li key={resource.id} className="flex items-center gap-2 py-2" data-managed-resource>
              <Icon name={KIND_ICON[resource.kind]} className="size-5 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block leading-snug"><bdi>{resource.label}</bdi></span>
                {resource.status === "PROCESSING" && (
                  <span className="muted" data-processing={resource.id}>
                    {resource.kind === "VIDEO" ? t("manage.processing", { pct: resource.progress ?? 0 }) : t("common.loading")}
                  </span>
                )}
                {resource.status === "FAILED" && (
                  <span className="text-sm text-danger">{resource.kind === "VIDEO" ? t("lecture.videoFailed") : t("lecture.failed")}</span>
                )}
                {resource.kind === "VIDEO" && resource.status === "READY" && resource.error?.startsWith("merge failed") && (
                  <span className="block text-sm text-danger" data-merge-error>{t("manage.mergeFailed")}</span>
                )}
              </span>
              <form action={moveResource} className="flex">
                <input type="hidden" name="lectureId" value={lecture.id} />
                <input type="hidden" name="id" value={resource.id} />
                <button name="direction" value="up" disabled={index === 0} aria-label={t("common.up")} className="btn btn-ghost px-2">
                  <Icon name="up" className="size-4" />
                </button>
                <button name="direction" value="down" disabled={index === lecture.resources.length - 1} aria-label={t("common.down")} className="btn btn-ghost px-2">
                  <Icon name="down" className="size-4" />
                </button>
              </form>
              <form action={deleteResource}>
                <input type="hidden" name="id" value={resource.id} />
                <ConfirmButton message={t("common.confirmDelete")} className="btn btn-ghost px-2 text-danger">
                  <Icon name="trash" className="size-4" />
                  <span className="sr-only">{t("common.delete")}</span>
                </ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
        {canMerge && (
          <ActionForm action={mergeVideos} className="space-y-2 rounded-2xl bg-soft p-4">
            <input type="hidden" name="lectureId" value={lecture.id} />
            <input type="hidden" name="merge" value="1" data-merge />
            <p className="muted text-sm">{t("manage.mergeHint", { n: videos.length })}</p>
            <SubmitButton className="btn">
              <Icon name="video" className="size-4" />
              {t("manage.mergeVideos")}
            </SubmitButton>
          </ActionForm>
        )}
        <UploadField url={`/api/upload?lectureId=${lecture.id}`} label={t("manage.files")} maxMb={env.MAX_UPLOAD_MB} />
        <VideoUploader lectureId={lecture.id} maxGb={env.MAX_VIDEO_UPLOAD_GB} />
        <div>
          <h3 className="label">{t("manage.addLink")}</h3>
          <ActionForm action={addLink} resetOnSuccess>
            <input type="hidden" name="lectureId" value={lecture.id} />
            <input name="label" required maxLength={200} placeholder={t("manage.linkLabel")} aria-label={t("manage.linkLabel")} dir="auto" className="input" />
            <input name="url" type="url" required placeholder="https://" aria-label={t("manage.linkUrl")} dir="ltr" className="input" />
            <SubmitButton className="btn">{t("common.add")}</SubmitButton>
          </ActionForm>
        </div>
      </section>

      <section className="space-y-4" data-pack-status={lecture.packStatus}>
        <h2 className="h2">{t("pack.flashcards")} · {t("pack.quiz")} · {t("pack.board")}</h2>
        <p className={lecture.packStatus === "FAILED" ? "text-sm text-danger" : "muted"}>
          {lecture.packStatus === "READY" ? t("pack.statusReady") : lecture.packStatus === "FAILED" ? t("pack.statusFailed") : lecture.packStatus === "PENDING" ? t("pack.statusPending") : "—"}
        </p>
        {lecture.packStatus === "FAILED" && lecture.packError && (
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-danger-soft p-3 text-xs text-danger" dir="ltr">{lecture.packError}</pre>
        )}
        {lecture.packStatus !== "PENDING" && (
          <form action={setPackPending}>
            <input type="hidden" name="lectureId" value={lecture.id} />
            <button type="submit" className="btn">{t("pack.generate")}</button>
          </form>
        )}
      </section>

      <section className="space-y-4" id="paste">
        <h2 className="h2">{t("pack.paste.title")}</h2>
        <p className="muted">{t("pack.paste.hint")}</p>
        <div className="rows">
          {(["board", "mindmap", "explainer", "quiz", "flashcards"] as const).map((part) => (
            <PastePartForm
              key={part}
              lectureId={lecture.id}
              part={part}
              initial={pasted[part]}
              example={part === "quiz" || part === "flashcards" ? EXAMPLES[part] : undefined}
              defaultOpen={part === "board" && !pasted.board}
            />
          ))}
        </div>
      </section>

      <section className="space-y-4" id="infographic-manage">
        <h2 className="h2">{t("pack.infographic")}</h2>
        {infographic ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind a session, not a static asset */}
            <img src={`/api/files/${infographic.fileId}`} alt={t("pack.infographicAlt", { title: lecture.title })} className="max-h-96 rounded-lg border border-line" />
            <form action={removeInfographic} data-delete-infographic-form>
              <input type="hidden" name="lectureId" value={lecture.id} />
              <span data-delete-infographic>
                <ConfirmButton message={t("pack.infographicManage.confirmDelete")} className="btn btn-ghost px-3 text-danger">
                  <Icon name="trash" className="size-4" />
                  {t("pack.infographicManage.delete")}
                </ConfirmButton>
              </span>
            </form>
          </>
        ) : (
          <p className="muted">{t("pack.infographicManage.none")}</p>
        )}
        <UploadField
          url={`/api/upload?infographicFor=${lecture.id}`}
          label={t("pack.infographicManage.upload")}
          accept=".png,.jpg,.jpeg,.webp"
          maxMb={INFOGRAPHIC_MAX_BYTES / 1024 / 1024}
          multiple={false}
          hint={t("pack.infographicManage.hint")}
        />
      </section>

      {/* Kept apart from the boxes above: this removes the whole lecture, not one part. */}
      <form action={deleteLecture} className="border-t border-line pt-6" data-delete-lecture>
        <input type="hidden" name="id" value={lecture.id} />
        <ConfirmButton message={t("manage.confirmDeleteLecture")}>
          <Icon name="trash" className="size-4" />
          {t("manage.deleteLecture")}
        </ConfirmButton>
      </form>
    </div>
  );
}
