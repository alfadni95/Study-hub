import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeAll, describe, expect, test } from "vitest";
import { POST } from "@/app/api/mcp/route";
import { POST as POST_LINK } from "@/app/api/mcp/k/[token]/route";
import { db } from "@/lib/db";
import { storeUpload } from "@/lib/files";
import * as content from "@/lib/services/content";
import { createApiToken, revokeApiToken } from "@/lib/services/tokens";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

const SLIDES = fs.readFileSync(path.join(import.meta.dirname, "e2e/fixtures/slides.pdf")); // 5 pages, page 3 in Arabic
let token = "";
let admin: Awaited<ReturnType<typeof makeUser>>;
const clients: Client[] = [];

beforeAll(async () => {
  admin = await makeUser("ADMIN");
  token = (await createApiToken(admin, "mcp tests")).token;
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

/** A real MCP client whose HTTP requests go straight to the route handler. */
async function connect(bearer: string = token) {
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/api/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${bearer}` } },
    fetch: async (url, init) => POST(new Request(url, init)),
  });
  await client.connect(transport);
  clients.push(client);
  return client;
}

type Result = Awaited<ReturnType<Client["callTool"]>>;
const textOf = (result: Result) => (result.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");
const jsonOf = (result: Result) => JSON.parse(textOf(result));

async function lectureWithSlides() {
  const course = await makeCourse();
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sampling", published: true });
  const file = await storeUpload(Readable.from([SLIDES]), "Sampling.pdf");
  await db.resource.create({ data: { lectureId: lecture.id, kind: "DOCUMENT", label: "Sampling", fileId: file.id, pdfFileId: file.id, status: "READY" } });
  return { course, lecture };
}

describe("who may connect", () => {
  test("no token, a wrong token and a revoked token are refused with 401", async () => {
    const call = (authorization?: string) =>
      POST(new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(authorization ? { authorization } : {}) },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }));
    expect((await call()).status).toBe(401);
    expect((await call("Bearer shk_nope")).status).toBe(401);
    const temp = await createApiToken(admin, "temp");
    await revokeApiToken(admin, temp.row.id);
    expect((await call(`Bearer ${temp.token}`)).status).toBe(401);
  });

  test("a token of an admin who was deactivated stops working", async () => {
    const other = await makeUser("ADMIN");
    const { token: theirs } = await createApiToken(other, "theirs");
    await db.user.update({ where: { id: other.id }, data: { active: false } });
    await expect(connect(theirs)).rejects.toThrow();
  });
});

describe("the secret link (for apps that cannot send a header, such as ChatGPT)", () => {
  /** A real MCP client using <site>/api/mcp/k/<token>, with no Authorization header. */
  async function connectByLink(secret: string) {
    const client = new Client({ name: "link-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://localhost:3000/api/mcp/k/${secret}`), {
      fetch: async (url, init) => POST_LINK(new Request(url, init), { params: Promise.resolve({ token: secret }) }),
    });
    await client.connect(transport);
    clients.push(client);
    return client;
  }

  test("a valid token in the address works like the header", async () => {
    const { course } = await lectureWithSlides();
    const client = await connectByLink(token);
    const courses = jsonOf(await client.callTool({ name: "list_courses", arguments: {} }));
    expect(courses.map((c: { code: string }) => c.code)).toContain(course.code);
  });

  test("a wrong, malformed or revoked token in the address is refused, and the answer is never cached", async () => {
    const call = (secret: string) =>
      POST_LINK(new Request(`http://localhost:3000/api/mcp/k/${secret}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }), { params: Promise.resolve({ token: secret }) });
    expect((await call("shk_nope")).status).toBe(401);
    expect((await call("not-a-token")).status).toBe(401);
    const temp = await createApiToken(admin, "temp link");
    await revokeApiToken(admin, temp.row.id);
    const refused = await call(temp.token);
    expect(refused.status).toBe(401);
    expect(refused.headers.get("cache-control")).toMatch(/no-store/);
  });
});

describe("tools", () => {
  test("the client sees the tools, the read-only ones marked as such, and the site's rules", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const name of ["list_courses", "list_lectures", "read_slides", "view_slides", "get_pack", "publish_pack", "update_pack_parts", "create_assignment", "list_reports", "resolve_report", "get_rules"]) {
      expect(names).toContain(name);
    }
    expect(tools.find((t) => t.name === "read_slides")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "publish_pack")?.annotations?.readOnlyHint).toBe(false);
    expect(client.getInstructions()).toMatch(/source\.page/);
    const rules = textOf(await client.callTool({ name: "get_rules", arguments: {} }));
    expect(rules).toMatch(/at most 80 words/);
    expect(rules).toMatch(/generalSummary \(optional/);
    expect(rules).toMatch(/translation \(optional/);
    expect(rules).toMatch(/slideNotes \(optional/);
    expect(tools.find((t) => t.name === "update_pack_parts")?.inputSchema.properties?.parts).toBeDefined();
    expect(JSON.stringify(tools.find((t) => t.name === "update_pack_parts"))).toMatch(/generalSummary, translation, slideNotes/);
  });

  test("courses and lectures are listed through the admin API", async () => {
    const { course, lecture } = await lectureWithSlides();
    const client = await connect();
    const courses = jsonOf(await client.callTool({ name: "list_courses", arguments: {} }));
    expect(courses.map((c: { code: string }) => c.code)).toContain(course.code);
    const lectures = jsonOf(await client.callTool({ name: "list_lectures", arguments: { course: course.code } }));
    expect(lectures.map((l: { id: string }) => l.id)).toEqual([lecture.id]);
    const shown = await client.callTool({ name: "get_lecture", arguments: { lectureId: lecture.id } });
    expect(textOf(shown)).toMatch(new RegExp(`/lectures/${lecture.id}`));
  });

  test("read_slides gives every page's text with its page number, Arabic included", async () => {
    const { lecture } = await lectureWithSlides();
    const client = await connect();
    const out = textOf(await client.callTool({ name: "read_slides", arguments: { lectureId: lecture.id } }));
    expect(out).toMatch(/5 pages/);
    expect(out).toMatch(/--- page 2 ---\s+Nyquist rate/);
    expect(out).toMatch(/--- page 3 ---\s+نظرية العينات/);
    expect(out).toMatch(/--- page 5 ---\s+Summary/);
    expect(out).toMatch(/End of the slides/);
    const part = textOf(await client.callTool({ name: "read_slides", arguments: { lectureId: lecture.id, fromPage: 4, toPage: 4 } }));
    expect(part).toMatch(/--- page 4 ---/);
    expect(part).not.toMatch(/--- page 3 ---/);
  });

  test("view_slides returns pictures of the chosen pages; a page that does not exist is an error", async () => {
    const { lecture } = await lectureWithSlides();
    const client = await connect();
    const result = await client.callTool({ name: "view_slides", arguments: { lectureId: lecture.id, pages: [2, 4] } });
    const images = (result.content as { type: string; data?: string; mimeType?: string }[]).filter((c) => c.type === "image");
    expect(images).toHaveLength(2);
    expect(images[0].mimeType).toBe("image/png");
    expect(Buffer.from(images[0].data!, "base64").subarray(1, 4).toString()).toBe("PNG");
    expect(textOf(result)).toMatch(/Page 2 of 5/);
    const missing = await client.callTool({ name: "view_slides", arguments: { lectureId: lecture.id, pages: [9] } });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toMatch(/1–5/);
  });

  test("a lecture without slides says so instead of failing", async () => {
    const course = await makeCourse();
    const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Empty", published: true });
    const client = await connect();
    const result = await client.callTool({ name: "read_slides", arguments: { lectureId: lecture.id } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no document/);
  });

  test("a pack is checked with dryRun, rejected with its problems, then published", async () => {
    const { lecture } = await lectureWithSlides();
    const client = await connect();
    const bad = await client.callTool({ name: "publish_pack", arguments: { lectureId: lecture.id, pack: { ...goodPack(), summary: "word ".repeat(120) }, dryRun: true } });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toMatch(/problems/);
    const dry = await client.callTool({ name: "publish_pack", arguments: { lectureId: lecture.id, pack: goodPack(), dryRun: true } });
    expect(jsonOf(dry)).toEqual({ ok: true, dryRun: true });
    expect((await db.lecture.findUniqueOrThrow({ where: { id: lecture.id } })).packStatus).not.toBe("READY");
    const done = await client.callTool({ name: "publish_pack", arguments: { lectureId: lecture.id, pack: goodPack(), dryRun: false } });
    expect(jsonOf(done).ok).toBe(true);
    const stored = jsonOf(await client.callTool({ name: "get_pack", arguments: { lectureId: lecture.id } }));
    expect(stored.summary).toBe(goodPack().summary);
  });

  test("an assignment is added with a Riyadh due time", async () => {
    const { course } = await lectureWithSlides();
    const client = await connect();
    const created = jsonOf(await client.callTool({ name: "create_assignment", arguments: { course: course.code, title: "HW 3", dueAt: "2026-12-03T23:59" } }));
    expect(created.dueAt).toBe("2026-12-03T20:59:00.000Z");
    const list = jsonOf(await client.callTool({ name: "list_assignments", arguments: { course: course.code } }));
    expect(list.map((a: { title: string }) => a.title)).toEqual(["HW 3"]);
  });

  test("an unknown lecture is a clear error, not a crash", async () => {
    const client = await connect();
    const result = await client.callTool({ name: "get_pack", arguments: { lectureId: "nope" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/not found/);
  });
});
