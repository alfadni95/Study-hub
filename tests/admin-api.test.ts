import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import * as packs from "@/lib/services/packs";
import { createApiToken, revokeApiToken } from "@/lib/services/tokens";
import * as route from "@/app/api/admin/v1/[...path]/route";
import { POST as startVideo } from "@/app/api/video-upload/route";
import { PATCH as sendVideo } from "@/app/api/video-upload/[id]/route";
import { makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const CLIP = fs.readFileSync(path.join(import.meta.dirname, "fixtures/clip-web.mp4"));
let token = "";
let admin: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
  admin = await makeUser("ADMIN");
  token = (await createApiToken(admin, "tests")).token;
});

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
async function api(method: Method, url: string, body?: unknown, headers: Record<string, string> = { authorization: `Bearer ${token}` }) {
  const isForm = body instanceof FormData;
  const request = new Request(`http://localhost:3000/api/admin/v1/${url}`, {
    method,
    headers: { ...headers, ...(body !== undefined && !isForm ? { "content-type": "application/json" } : {}) },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const segments = url.split("?")[0].split("/");
  return route[method](request, { params: Promise.resolve({ path: segments }) });
}
const json = async (method: Method, url: string, body?: unknown) => {
  const res = await api(method, url, body);
  return { status: res.status, body: await res.json() };
};
let counter = 0;
async function courseAndLecture() {
  counter += 1;
  const course = (await json("POST", "courses", { code: `API${counter}`, title: "API course" })).body;
  const lecture = (await json("POST", "lectures", { course: course.code, title: "Sampling" })).body;
  return { course, lecture };
}
const form = (name: string, bytes: Buffer) => {
  const body = new FormData();
  body.append("file", new File([new Uint8Array(bytes)], name));
  return body;
};

describe("who may use the admin API", () => {
  test("no token, a wrong token, a revoked token and a browser session are all refused with 401", async () => {
    expect((await api("GET", "courses", undefined, {})).status).toBe(401);
    expect((await api("GET", "courses", undefined, { authorization: "Bearer shk_nope" })).status).toBe(401);
    const cookie = `sh_session=${await createSession(admin.id)}`;
    expect((await api("GET", "courses", undefined, { cookie })).status).toBe(401);
    const temp = await createApiToken(admin, "temp");
    expect((await api("GET", "courses", undefined, { authorization: `Bearer ${temp.token}` })).status).toBe(200);
    await revokeApiToken(admin, temp.row.id);
    expect((await api("GET", "courses", undefined, { authorization: `Bearer ${temp.token}` })).status).toBe(401);
  });

  test("an unknown path is 404 and a bad body is 400, both as JSON", async () => {
    expect(await json("GET", "nothing/here")).toEqual({ status: 404, body: { error: "not found" } });
    expect((await json("POST", "courses", { code: "" })).status).toBe(400);
  });
});

describe("courses and lectures", () => {
  test("create a course, then a lecture by course code; numbers follow on; lectures are listed", async () => {
    const { course, lecture } = await courseAndLecture();
    expect(lecture).toMatchObject({ number: 1, title: "Sampling", published: true, packStatus: "NONE" });
    const second = (await json("POST", "lectures", { course: course.id, title: "Aliasing", generatePack: true, date: "2026-11-22" })).body;
    expect(second).toMatchObject({ number: 2, packStatus: "PENDING" });
    const listed = (await json("GET", `courses/${course.code}/lectures`)).body;
    expect(listed.map((l: { title: string }) => l.title)).toEqual(["Sampling", "Aliasing"]);
    expect((await json("GET", "courses")).body.some((c: { code: string }) => c.code === course.code)).toBe(true);
    expect((await json("POST", "lectures", { course: "NOPE", title: "x" })).status).toBe(404);
  });

  test("update a lecture; ask for a pack", async () => {
    const { lecture } = await courseAndLecture();
    const updated = (await json("PATCH", `lectures/${lecture.id}`, { title: "Sampling theorem", published: false, packStatus: "PENDING" })).body;
    expect(updated).toMatchObject({ title: "Sampling theorem", published: false, packStatus: "PENDING", number: 1 });
  });
});

describe("resources", () => {
  test("upload a PDF and add a link; the lecture shows both; the PDF can be fetched back", async () => {
    const { lecture } = await courseAndLecture();
    expect((await api("POST", `lectures/${lecture.id}/resources`, form("Week 1.pdf", PDF))).status).toBe(200);
    expect((await json("POST", `lectures/${lecture.id}/resources`, { label: "NotebookLM", url: "https://notebooklm.google.com/x" })).status).toBe(200);
    expect((await json("POST", `lectures/${lecture.id}/resources`, { label: "bad", url: "javascript:alert(1)" })).status).toBe(400);
    const detail = (await json("GET", `lectures/${lecture.id}`)).body;
    expect(detail.resources.map((r: { kind: string; label: string; status: string; hasPdf: boolean }) => [r.kind, r.label, r.status, r.hasPdf])).toEqual([
      ["DOCUMENT", "Week 1", "READY", true],
      ["LINK", "NotebookLM", "READY", false],
    ]);
    const pdf = await api("GET", `lectures/${lecture.id}/document`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await pdf.arrayBuffer())).toEqual(PDF);
  });

  test("course files: upload a PDF by course code, add a link, list both in order, delete the link", async () => {
    const { course } = await courseAndLecture();
    expect((await api("POST", `courses/${course.code}/files`, form("Bentley 4th ed.pdf", PDF))).status).toBe(200);
    const added = await json("POST", `courses/${course.code}/files`, { label: "NotebookLM", url: "https://notebooklm.google.com/x" });
    expect(added.status).toBe(200);
    const list = async () => (await json("GET", `courses/${course.id}/files`)).body as { id: string; kind: string; label: string; url: string | null; status: string }[];
    expect((await list()).map((f) => [f.kind, f.label, f.url, f.status])).toEqual([
      ["DOCUMENT", "Bentley 4th ed", null, "READY"],
      ["LINK", "NotebookLM", "https://notebooklm.google.com/x", "READY"],
    ]);
    expect((await api("DELETE", `courses/${course.code}/files/${added.body.id}`)).status).toBe(200);
    expect((await list()).map((f) => f.label)).toEqual(["Bentley 4th ed"]);
    const lectures = (await json("GET", `courses/${course.code}/lectures`)).body as { resources?: unknown[] }[];
    expect(lectures).toHaveLength(1); // course files are not lectures
  });

  test("deleting a file through another course → 404, the file stays", async () => {
    const { course } = await courseAndLecture();
    const { course: other } = await courseAndLecture();
    await api("POST", `courses/${course.code}/files`, form("book.pdf", PDF));
    const [file] = (await json("GET", `courses/${course.code}/files`)).body as { id: string }[];
    expect((await api("DELETE", `courses/${other.code}/files/${file.id}`)).status).toBe(404);
    expect((await json("GET", `courses/${course.code}/files`)).body).toHaveLength(1);
  });

  test("the document is 404 when there is none and 409 while a PowerPoint is still converting", async () => {
    const { lecture } = await courseAndLecture();
    expect((await api("GET", `lectures/${lecture.id}/document`)).status).toBe(404);
    const zip = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), Buffer.alloc(40)]);
    await api("POST", `lectures/${lecture.id}/resources`, form("deck.pptx", zip));
    const waiting = await json("GET", `lectures/${lecture.id}/document`);
    expect(waiting.status).toBe(409);
    expect(waiting.body.error).toMatch(/still being converted/);
  });

  test("a disguised file is refused", async () => {
    const { lecture } = await courseAndLecture();
    expect((await api("POST", `lectures/${lecture.id}/resources`, form("tool.pdf", Buffer.from("MZ not a pdf")))).status).toBe(415);
  });

  test("the resumable video upload accepts the API token (no browser origin needed)", async () => {
    const { lecture } = await courseAndLecture();
    const auth = { authorization: `Bearer ${token}` };
    const started = await startVideo(
      new Request("http://localhost:3000/api/video-upload", {
        method: "POST",
        headers: { ...auth, "content-type": "application/json" },
        body: JSON.stringify({ lectureId: lecture.id, name: "rec.mp4", size: CLIP.length }),
      }),
    );
    expect(started.status).toBe(201);
    const { id } = await started.json();
    const sent = await sendVideo(
      new Request(`http://localhost:3000/api/video-upload/${id}`, { method: "PATCH", headers: { ...auth, "upload-offset": "0" }, body: new Uint8Array(CLIP) }),
      { params: Promise.resolve({ id }) },
    );
    expect((await sent.json()).done).toBe(true);
    // without a token and without a same-origin browser session it is still refused
    const anonymous = await startVideo(
      new Request("http://localhost:3000/api/video-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lectureId: lecture.id, name: "rec.mp4", size: 10 }) }),
    );
    expect(anonymous.status).toBe(403);
  });
});

describe("study packs", () => {
  test("a valid pack is published; the lecture is READY and leaves the pending list", async () => {
    const { lecture } = await courseAndLecture();
    await json("PATCH", `lectures/${lecture.id}`, { packStatus: "PENDING" });
    expect((await json("GET", "pending")).body.map((l: { id: string }) => l.id)).toContain(lecture.id);
    expect(await json("PUT", `lectures/${lecture.id}/pack`, goodPack())).toEqual({ status: 200, body: { ok: true, packStatus: "READY" } });
    expect((await json("GET", "pending")).body.map((l: { id: string }) => l.id)).not.toContain(lecture.id);
    const stored = (await json("GET", `lectures/${lecture.id}/pack`)).body;
    expect(stored.quiz).toHaveLength(10);
    expect(stored.board).toContain("<h1>Sampling</h1>");
  });

  test("an invalid pack is rejected with 422 and a readable list of problems", async () => {
    const { lecture } = await courseAndLecture();
    const bad = { ...goodPack(), summary: Array.from({ length: 95 }, () => "w").join(" "), objectives: ["one"] };
    const res = await json("PUT", `lectures/${lecture.id}/pack`, bad);
    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: "The study pack was rejected.",
      problems: ["objectives: must have 3 to 6 items (it has 1)", "summary: must be at most 80 words (it has 95)"],
    });
    expect((await json("GET", `lectures/${lecture.id}`)).body).toMatchObject({ packStatus: "FAILED" });
    expect((await json("GET", `lectures/${lecture.id}/pack`)).status).toBe(404);
  });

  test("dry run validates only; PATCH replaces one part", async () => {
    const { lecture } = await courseAndLecture();
    expect((await json("PUT", `lectures/${lecture.id}/pack?dryRun=1`, goodPack())).body).toEqual({ ok: true, dryRun: true });
    expect((await json("GET", `lectures/${lecture.id}/pack`)).status).toBe(404);
    await json("PUT", `lectures/${lecture.id}/pack`, goodPack());
    expect((await json("PATCH", `lectures/${lecture.id}/pack`, { summary: "Shorter." })).status).toBe(200);
    expect((await json("GET", `lectures/${lecture.id}/pack`)).body.summary).toBe("Shorter.");
    expect((await json("PUT", `lectures/${lecture.id}/pack`, "not json at all")).status).toBe(422);
  });
});

describe("assignments, reports, storage", () => {
  test("create and update an assignment; the due time is Riyadh time", async () => {
    const { course, lecture } = await courseAndLecture();
    const created = await json("POST", "assignments", { course: course.code, title: "HW3", dueAt: "2026-11-26T23:59", lectureId: lecture.id, submitUrl: "https://lms.example/hw3" });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({ title: "HW3", dueAt: "2026-11-26T20:59:00.000Z", published: true });
    const updated = await json("PATCH", `assignments/${created.body.id}`, { title: "HW3 (extended)", dueAt: "2026-11-28T12:00" });
    expect(updated.body).toMatchObject({ title: "HW3 (extended)", dueAt: "2026-11-28T09:00:00.000Z", submitUrl: "https://lms.example/hw3" });
    expect((await api("POST", `assignments/${created.body.id}/attachments`, form("hw3.pdf", PDF))).status).toBe(200);
    const listed = (await json("GET", `assignments?course=${course.code}`)).body;
    expect(listed).toHaveLength(1);
    expect(listed[0].attachments).toEqual(["hw3.pdf"]);
    expect((await json("POST", "assignments", { course: course.code, title: "bad", dueAt: "next Thursday" })).status).toBe(400);
  });

  test("list open reports and resolve one", async () => {
    const { lecture } = await courseAndLecture();
    await json("PUT", `lectures/${lecture.id}/pack`, goodPack());
    const student = await makeUser();
    const report = await packs.createReport(student, { lectureId: lecture.id, part: "SUMMARY", message: "The summary says 3x, the slide says 2x" });
    const open = (await json("GET", "reports")).body;
    const mine = open.find((r: { id: string }) => r.id === report.id);
    expect(mine).toMatchObject({ part: "SUMMARY", message: "The summary says 3x, the slide says 2x", lecture: { id: lecture.id } });
    expect(JSON.stringify(mine)).not.toContain(student.email);
    expect((await json("POST", `reports/${report.id}/resolve`, { status: "RESOLVED", resolution: "Corrected to 2x" })).status).toBe(200);
    expect((await json("GET", "reports")).body.some((r: { id: string }) => r.id === report.id)).toBe(false);
    expect((await json("GET", "reports?status=RESOLVED")).body.some((r: { id: string }) => r.id === report.id)).toBe(true);
  });

  test("storage summary", async () => {
    const { body } = await json("GET", "storage");
    expect(body.disk.total).toBeGreaterThan(0);
    expect(typeof body.videoBytes).toBe("number");
  });

  test("the token never appears in the database in clear text", async () => {
    const rows = await db.apiToken.findMany();
    expect(rows.some((row) => row.tokenHash.includes(token.slice(4)))).toBe(false);
  });
});

describe("general summary and translation through the admin API", () => {
  test("PATCH stores them, GET returns them, a bad translation is refused with its field", async () => {
    const { lecture } = await courseAndLecture();
    const sheet = "## Signals\n- carries the measured quantity";
    const translation = { lang: "ar", objectives: ["أ", "ب", "ج"], summary: "ملخص قصير." };
    expect((await json("PATCH", `lectures/${lecture.id}/pack`, { generalSummary: sheet, translation })).status).toBe(200);
    const pack = (await json("GET", `lectures/${lecture.id}/pack`)).body;
    expect(pack.generalSummary).toBe(sheet);
    expect(pack.translation).toEqual(translation);
    const refused = await json("PATCH", `lectures/${lecture.id}/pack`, { translation: { ...translation, lang: "fr" } });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/translation\.lang/);
  });
});

describe("slide notes through the admin API", () => {
  test("PATCH stores them for the lecture's document, GET returns them, another lecture's document is refused", async () => {
    const { course, lecture } = await courseAndLecture();
    const document = await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Slides" } });
    const slideNotes = { resourceId: document.id, slides: [{ page: 1, title: "المقدمة", translation: "ترجمة", explanation: "شرح مبسط" }] };
    expect((await json("PATCH", `lectures/${lecture.id}/pack`, { slideNotes })).status).toBe(200);
    expect((await json("GET", `lectures/${lecture.id}/pack`)).body.slideNotes).toEqual(slideNotes);
    const other = await db.lecture.create({ data: { courseId: course.id, number: 99, title: "Other" } });
    const elsewhere = await db.resource.create({ data: { lectureId: other.id, kind: "DOCUMENT", label: "Other" } });
    const refused = await json("PATCH", `lectures/${lecture.id}/pack`, { slideNotes: { ...slideNotes, resourceId: elsewhere.id } });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).toMatch(/slideNotes\.resourceId: must be a document of this lecture/);
  });
});

describe("infographic and mind map through the admin API", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const MAP = "<!doctype html><html><body>Map</body></html>";

  test("PUT stores the image, GET pack shows where it is, DELETE removes it; the mind map goes with the pack", async () => {
    const { lecture } = await courseAndLecture();
    expect((await api("PUT", `lectures/${lecture.id}/infographic`, form("infographic.png", PNG))).status).toBe(200);
    expect((await json("PATCH", `lectures/${lecture.id}/pack`, { mindmap: MAP })).status).toBe(200);
    const pack = (await json("GET", `lectures/${lecture.id}/pack`)).body;
    expect(pack.infographic).toMatch(/^\/api\/files\/[a-z0-9]+$/);
    expect(pack.mindmap).toBe(MAP);
    expect((await json("DELETE", `lectures/${lecture.id}/infographic`)).status).toBe(200);
    expect((await json("GET", `lectures/${lecture.id}/pack`)).body.infographic).toBeUndefined();
  });

  test("a file that is not an image is refused", async () => {
    const { lecture } = await courseAndLecture();
    expect((await api("PUT", `lectures/${lecture.id}/infographic`, form("slides.pdf", PDF))).status).toBe(415);
  });
});
