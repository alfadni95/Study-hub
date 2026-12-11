// The infographic (an image) and the mind map (interactive HTML) of a lecture's study pack.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { db } from "@/lib/db";
import { storeGenerated, storedPath } from "@/lib/files";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

export const MAP = '<!DOCTYPE html>\n<html lang="en"><body><div id="root">Signals and noise</div><script>document.getElementById("root").onclick=()=>{}</script></body></html>';
// The smallest valid PNG (1×1, transparent).
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function setup() {
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const student = await makeUser();
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Signals", published: true });
  return { admin, instructor, student, course, lecture };
}
const status = async (lectureId: string) => (await db.lecture.findUniqueOrThrow({ where: { id: lectureId } })).packStatus;
async function image(name = "infographic.png") {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "info-")), name);
  fs.writeFileSync(tmp, PNG);
  return storeGenerated(tmp, name, "image/png");
}

describe("the mind map", () => {
  test("is a pack part with the board's rules, shown to students and not needed for READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    expect(await status(s.lecture.id)).toBe("READY");
    await packs.putPack(s.admin, s.lecture.id, { mindmap: MAP }, { partial: true });
    expect(await status(s.lecture.id)).toBe("READY");
    expect((await packs.getPack(s.student, s.lecture.id))?.hasMindmap).toBe(true);
    expect(await packs.getMindmapHtml(s.student, s.lecture.id)).toBe(MAP);
    expect((await packs.getPackRaw(s.admin, s.lecture.id)).mindmap).toBe(MAP);
  });

  test("a whole pack is complete without a mind map; one with only a mind map is not READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { mindmap: MAP }, { partial: true });
    expect(await status(s.lecture.id)).toBe("PENDING");
    const other = await content.saveLecture(s.admin, { courseId: s.course.id, number: 2, title: "Noise", published: true });
    await packs.putPack(s.admin, other.id, { ...goodPack(), mindmap: MAP });
    expect(await status(other.id)).toBe("READY");
  });

  test("is refused like a board: not HTML, or using storage", async () => {
    const s = await setup();
    await expect(packs.putPack(s.admin, s.lecture.id, { mindmap: "just text" }, { partial: true })).rejects.toThrow(/mindmap: must be a complete HTML document/);
    await expect(packs.putPack(s.admin, s.lecture.id, { mindmap: "<html><script>localStorage.x=1</script></html>" }, { partial: true })).rejects.toThrow(/mindmap: must not use localStorage/);
  });

  test("can be pasted, read back and removed by staff", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.savePastedPart(s.instructor, s.lecture.id, "mindmap", MAP);
    expect((await packs.pastedParts(s.instructor, s.lecture.id)).mindmap).toBe(MAP);
    expect(await status(s.lecture.id)).toBe("READY");
    await packs.deletePackPart(s.instructor, s.lecture.id, "mindmap");
    expect((await packs.getPack(s.student, s.lecture.id))?.hasMindmap).toBe(false);
    expect(await status(s.lecture.id)).toBe("READY"); // losing an optional part keeps READY
  });

  test("a hidden lecture's mind map is refused to students", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { mindmap: MAP }, { partial: true });
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    await expect(packs.getMindmapHtml(s.student, s.lecture.id)).rejects.toThrow();
    expect(await packs.getMindmapHtml(s.instructor, s.lecture.id)).toBe(MAP);
  });
});

describe("the infographic", () => {
  test("is set, shown with its size, and replacing it deletes the old file", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    const first = await image();
    await packs.setInfographic(s.instructor, s.lecture.id, first.id);
    expect((await packs.getPack(s.student, s.lecture.id))?.infographic).toEqual({ fileId: first.id, size: PNG.length });
    expect((await packs.getPackRaw(s.admin, s.lecture.id)).infographic).toBe(`/api/files/${first.id}`);
    const second = await image("v2.png");
    await packs.setInfographic(s.instructor, s.lecture.id, second.id);
    expect((await packs.getPack(s.student, s.lecture.id))?.infographic?.fileId).toBe(second.id);
    expect(await db.storedFile.findUnique({ where: { id: first.id } })).toBeNull();
    expect(fs.existsSync(storedPath(first))).toBe(false);
    expect(await status(s.lecture.id)).toBe("READY");
  });

  test("works on a lecture without a pack yet, and removing it deletes the file and keeps READY", async () => {
    const s = await setup();
    const file = await image();
    await packs.setInfographic(s.admin, s.lecture.id, file.id);
    expect((await packs.getPack(s.student, s.lecture.id))?.infographic?.fileId).toBe(file.id);
    expect(await status(s.lecture.id)).toBe("NONE");
    await packs.putPack(s.admin, s.lecture.id, goodPack(), { partial: true });
    expect(await status(s.lecture.id)).toBe("READY");
    await packs.deleteInfographic(s.admin, s.lecture.id);
    expect((await packs.getPack(s.student, s.lecture.id))?.infographic).toBeNull();
    expect(await db.storedFile.findUnique({ where: { id: file.id } })).toBeNull();
    expect(await status(s.lecture.id)).toBe("READY");
  });

  test("only staff of the course can set or remove it", async () => {
    const s = await setup();
    const file = await image();
    await expect(packs.setInfographic(s.student, s.lecture.id, file.id)).rejects.toThrow();
    const outsider = await makeUser("INSTRUCTOR");
    await expect(packs.setInfographic(outsider, s.lecture.id, file.id)).rejects.toThrow();
    await expect(packs.deleteInfographic(s.student, s.lecture.id)).rejects.toThrow();
  });

  test("deleting the lecture or the course deletes the image file", async () => {
    const s = await setup();
    const file = await image();
    await packs.setInfographic(s.admin, s.lecture.id, file.id);
    await content.deleteLecture(s.admin, s.lecture.id);
    expect(await db.storedFile.findUnique({ where: { id: file.id } })).toBeNull();
    expect(fs.existsSync(storedPath(file))).toBe(false);

    const lecture = await content.saveLecture(s.admin, { courseId: s.course.id, number: 3, title: "More", published: true });
    const other = await image();
    await packs.setInfographic(s.admin, lecture.id, other.id);
    await content.deleteCourse(s.admin, s.course.id);
    expect(await db.storedFile.findUnique({ where: { id: other.id } })).toBeNull();
  });
});

describe("reports", () => {
  test("students can report the infographic and the mind map", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), mindmap: MAP });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "MINDMAP", message: "Branch 2 is wrong" });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "INFOGRAPHIC", message: "Typo in the title" });
    expect((await packs.listReports(s.admin)).map((r) => r.part).sort()).toEqual(["INFOGRAPHIC", "MINDMAP"]);
  });
});
