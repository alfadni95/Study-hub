import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { adminApi } from "./adminApi";
import { json } from "./api";
import { ForbiddenError } from "./auth";
import { env } from "./env";
import { MCP_RULES } from "./mcpRules";
import { NotFoundError } from "./services/content";
import { userFromBearer } from "./services/tokens";
import { MAX_IMAGES, SlidesUnavailableError, slideImages, slidesText } from "./services/slides";

// The site's MCP server (/api/mcp): lets an assistant app (Claude, ChatGPT, Gemini…) manage the site
// with an API token, also from a phone. Every tool goes through the admin API code (src/lib/adminApi.ts),
// so it has exactly the same rules, checks and permissions as tools/hub.

const text = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failure = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

/** Calls the admin API as `user` and turns its answer into a tool result. */
async function api(user: User, method: string, route: string, body?: unknown): Promise<CallToolResult> {
  const url = new URL(route, "http://mcp.internal/");
  const request = new Request(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await adminApi(user, method, url.pathname.split("/").filter(Boolean).map(decodeURIComponent), request);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return failure(JSON.stringify(result, null, 2));
  return text(result);
}

const id = (what: string) => z.string().min(1).describe(`The ${what}'s id`);
const course = z.string().min(1).describe("The course code (e.g. IMS) or id");
const path = (...parts: string[]) => parts.map(encodeURIComponent).join("/");
const read = { readOnlyHint: true, openWorldHint: false } as const;
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

export function createMcpServer(user: User, siteUrl: string): McpServer {
  const server = new McpServer({ name: "study-hub", version: "1.0.0" }, { instructions: MCP_RULES });
  const tool = server.registerTool.bind(server);

  tool("get_rules", { title: "Rules for study packs", description: "The site's workflow and the rules every study pack must follow. Read them before writing or changing a pack.", annotations: read },
    async () => text(MCP_RULES));

  // ---- courses and lectures ----
  tool("list_courses", { title: "List courses", description: "All courses with their id, code, title and number of lectures.", annotations: read },
    async () => api(user, "GET", "courses"));
  tool("list_lectures", { title: "List lectures", description: "The lectures of one course, with their pack status.", inputSchema: { course }, annotations: read },
    async ({ course: c }) => api(user, "GET", path("courses", c, "lectures")));
  tool("get_lecture", { title: "Show a lecture", description: "One lecture with its files (documents, audio, video, links) and pack status.", inputSchema: { lectureId: id("lecture") }, annotations: read },
    async ({ lectureId }) => {
      const result = await api(user, "GET", path("lectures", lectureId));
      if (!result.isError) result.content.push({ type: "text", text: `Address: ${siteUrl}/lectures/${lectureId}` });
      return result;
    });
  tool("list_pending", { title: "Lectures waiting for a pack", description: "Lectures marked as waiting for a study pack.", annotations: read },
    async () => api(user, "GET", "pending"));
  tool("create_lecture", {
    title: "Create a lecture",
    description: "Creates a lecture in a course (files are uploaded on the site). The number follows the last lecture unless given.",
    inputSchema: {
      course,
      title: z.string().min(1),
      number: z.number().int().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("YYYY-MM-DD"),
      published: z.boolean().optional().describe("Visible to students (default true)"),
      generatePack: z.boolean().optional().describe("Mark as waiting for a study pack"),
    },
    annotations: write,
  }, async (input) => api(user, "POST", "lectures", input));
  tool("update_lecture", {
    title: "Change a lecture",
    description: "Changes a lecture's title, number, date, visibility, or marks it as waiting for a pack (PENDING) or not (NONE).",
    inputSchema: {
      lectureId: id("lecture"),
      title: z.string().min(1).optional(),
      number: z.number().int().optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      published: z.boolean().optional(),
      packStatus: z.enum(["PENDING", "NONE"]).optional(),
    },
    annotations: write,
  }, async ({ lectureId, ...changes }) => api(user, "PATCH", path("lectures", lectureId), changes));
  tool("add_link", { title: "Add a link to a lecture", description: "Adds a web link (e.g. a recording or a reference) to a lecture.",
    inputSchema: { lectureId: id("lecture"), label: z.string().min(1), url: z.string().url() }, annotations: write },
  async ({ lectureId, ...link }) => api(user, "POST", path("lectures", lectureId, "resources"), link));

  // ---- slides ----
  tool("read_slides", {
    title: "Read a lecture's slides",
    description: "The text of the lecture's slides, page by page (pages counted from 1). Long lectures come in parts: call again with fromPage = nextPage until nextPage is null.",
    inputSchema: {
      lectureId: id("lecture"),
      fromPage: z.number().int().min(1).optional(),
      toPage: z.number().int().min(1).optional(),
      resourceId: z.string().optional().describe("A specific document of the lecture (default: the first ready one)"),
    },
    annotations: read,
  }, async ({ lectureId, fromPage, toPage, resourceId }) => {
    try {
      const result = await slidesText(user, lectureId, { from: fromPage, to: toPage, resourceId });
      const body = result.pages.map((p) => `--- page ${p.page} ---\n${p.text || "(no text on this page: look at it with view_slides)"}`).join("\n\n");
      const footer = result.nextPage ? `\n\n[Continues: call read_slides with fromPage ${result.nextPage}.]` : "\n\n[End of the slides.]";
      return text(`${result.label} — ${result.pageCount} pages\n\n${body}${footer}`);
    } catch (error) {
      return slideFailure(error);
    }
  });
  tool("view_slides", {
    title: "Look at slide pages",
    description: `Pictures of up to ${MAX_IMAGES} pages, for diagrams, tables and formulas that the text does not show well.`,
    inputSchema: { lectureId: id("lecture"), pages: z.array(z.number().int().min(1)).min(1).max(MAX_IMAGES), resourceId: z.string().optional() },
    annotations: read,
  }, async ({ lectureId, pages, resourceId }) => {
    try {
      const result = await slideImages(user, lectureId, pages, { resourceId });
      return {
        content: result.images.flatMap(({ page, png }) => [
          { type: "text" as const, text: `Page ${page} of ${result.pageCount}:` },
          { type: "image" as const, data: png.toString("base64"), mimeType: "image/png" },
        ]),
      };
    } catch (error) {
      return slideFailure(error);
    }
  });

  // ---- study packs ----
  const pack = z.record(z.string(), z.unknown());
  tool("get_pack", { title: "Show a study pack", description: "The lecture's study pack as stored: objectives, summary, board, quiz, flashcards, mindmap, explainer, generalSummary, translation, slideNotes, and the infographic's address (missing parts are absent).", inputSchema: { lectureId: id("lecture") }, annotations: read },
    async ({ lectureId }) => api(user, "GET", path("lectures", lectureId, "pack")));
  tool("publish_pack", {
    title: "Publish a whole study pack",
    description: "Replaces the lecture's whole pack with { objectives, summary, board, quiz, flashcards }. Use dryRun: true first; a rejected pack lists its problems. Follow get_rules.",
    inputSchema: { lectureId: id("lecture"), pack: pack.describe("{ objectives: string[], summary: string, board: string (HTML), quiz: [...], flashcards: [...] }"), dryRun: z.boolean() },
    annotations: { ...write, destructiveHint: true },
  }, async ({ lectureId, pack: body, dryRun }) => api(user, "PUT", `${path("lectures", lectureId, "pack")}${dryRun ? "?dryRun=1" : ""}`, body));
  tool("update_pack_parts", {
    title: "Replace some parts of a study pack",
    description: "Replaces only the parts given (e.g. { quiz: [...] }) and keeps the others. Use dryRun: true first. Follow get_rules.",
    inputSchema: { lectureId: id("lecture"), parts: pack.describe("Any of objectives, summary, board, quiz, flashcards, mindmap, explainer, generalSummary, translation, slideNotes"), dryRun: z.boolean() },
    annotations: write,
  }, async ({ lectureId, parts, dryRun }) => api(user, "PATCH", `${path("lectures", lectureId, "pack")}${dryRun ? "?dryRun=1" : ""}`, parts));

  // ---- assignments ----
  tool("list_assignments", { title: "List assignments", description: "Assignments, optionally of one course, with their due time (UTC) and attachments.", inputSchema: { course: course.optional() }, annotations: read },
    async ({ course: c }) => api(user, "GET", c ? `assignments?course=${encodeURIComponent(c)}` : "assignments"));
  const assignmentFields = {
    title: z.string().min(1),
    dueAt: z.string().describe('Riyadh time, "YYYY-MM-DDTHH:mm" (e.g. "2026-12-03T23:59")'),
    description: z.string().optional(),
    submitUrl: z.string().optional().describe("Where students hand it in, if online"),
    lectureId: z.string().nullable().optional().describe("The lecture it belongs to, if any"),
    published: z.boolean().optional(),
  };
  tool("create_assignment", { title: "Add an assignment", description: "Adds a homework, lab report or project with its deadline (files are attached on the site).", inputSchema: { course, ...assignmentFields }, annotations: write },
    async (input) => api(user, "POST", "assignments", input));
  tool("update_assignment", { title: "Change an assignment", description: "Changes an assignment's title, deadline, description, link, lecture or visibility.",
    inputSchema: { assignmentId: id("assignment"), ...Object.fromEntries(Object.entries(assignmentFields).map(([k, v]) => [k, v.optional()])) }, annotations: write },
  async ({ assignmentId, ...changes }) => api(user, "PATCH", path("assignments", String(assignmentId)), changes));

  // ---- error reports ----
  tool("list_reports", { title: "Students' error reports", description: "Errors students reported in study packs (default: the open ones).",
    inputSchema: { status: z.enum(["OPEN", "RESOLVED", "DISMISSED", "ALL"]).optional() }, annotations: read },
  async ({ status }) => api(user, "GET", `reports?status=${status ?? "OPEN"}`));
  tool("resolve_report", { title: "Close an error report", description: "Marks a report RESOLVED (after fixing the pack) or DISMISSED (the material was right), with a short note for the student.",
    inputSchema: { reportId: id("report"), status: z.enum(["RESOLVED", "DISMISSED"]), resolution: z.string().max(2000).optional() }, annotations: write },
  async ({ reportId, ...body }) => api(user, "POST", path("reports", reportId, "resolve"), body));

  tool("storage", { title: "Disk and storage", description: "Disk use, space taken by videos, other files and the database.", annotations: read },
    async () => api(user, "GET", "storage"));

  return server;
}

function slideFailure(error: unknown): CallToolResult {
  if (error instanceof SlidesUnavailableError) return failure(error.message);
  if (error instanceof NotFoundError) return failure("No such lecture.");
  if (error instanceof ForbiddenError) return failure("Not allowed.");
  throw error;
}

/**
 * Answers one MCP request for the holder of an API token. `token` is the raw token (from the
 * Authorization header, or from the secret address for apps that cannot send headers).
 * Stateless: every request gets a fresh server, so nothing is kept between requests.
 */
export async function serveMcp(request: Request, token: string | null): Promise<Response> {
  const user = token ? await userFromBearer(`Bearer ${token}`) : null;
  if (!user) {
    const refused = json(401, { error: "A valid API token is required (Authorization: Bearer …)." });
    refused.headers.set("Cache-Control", "no-store");
    return refused;
  }
  const server = createMcpServer(user, env.APP_URL.replace(/\/$/, ""));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } finally {
    void server.close();
  }
}
