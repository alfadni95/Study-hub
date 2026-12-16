// The detailed explanation («الشرح المفصّل»): a long interactive HTML page of the lecture, next to
// the general summary, and the tool that renders its maths ahead of time.
import { describe, expect, test } from "vitest";
import { createSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { validatePack } from "@/lib/pack";
import * as content from "@/lib/services/content";
import * as packs from "@/lib/services/packs";
import { GET as explainerRoute } from "@/app/api/packs/[lectureId]/explainer/route";
import { isolateNumbers, renderMath, unrenderMath } from "../tools/render-math.mjs";
import { makeCourse, makeUser } from "./helpers/factory";
import { goodPack } from "./pack.test";

const PAGE = '<!doctype html>\n<html lang="ar" dir="rtl"><head><title>شرح</title></head><body><h1>المحاضرة</h1></body></html>';

async function setup() {
  const admin = await makeUser("ADMIN");
  const instructor = await makeUser("INSTRUCTOR");
  const student = await makeUser();
  const course = await makeCourse([instructor.id]);
  const lecture = await content.saveLecture(admin, { courseId: course.id, number: 1, title: "Sensors", published: true });
  return { admin, instructor, student, course, lecture };
}
const status = async (lectureId: string) => (await db.lecture.findUniqueOrThrow({ where: { id: lectureId } })).packStatus;
const errorsOf = (input: unknown) => {
  const result = validatePack(input, { partial: true });
  return result.ok ? [] : result.errors;
};

describe("the detailed explanation", () => {
  test("is an optional pack part, shown to students; a READY pack stays READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), generalSummary: "## Sensors\n- $L = L_0/(1+\\alpha d)$" });
    await packs.putPack(s.admin, s.lecture.id, { explainer: PAGE }, { partial: true });
    expect(await status(s.lecture.id)).toBe("READY");
    expect((await packs.getPack(s.student, s.lecture.id))?.hasExplainer).toBe(true);
    expect(await packs.getExplainerHtml(s.student, s.lecture.id)).toBe(PAGE);
    expect((await packs.getPackRaw(s.admin, s.lecture.id)).explainer).toBe(PAGE);
    // The general summary is a separate part: adding the explanation does not touch it.
    expect((await packs.getPack(s.student, s.lecture.id))?.generalSummary).toBe("## Sensors\n- $L = L_0/(1+\\alpha d)$");
  });

  test("alone it does not make a pack complete", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { explainer: PAGE }, { partial: true });
    expect(await status(s.lecture.id)).toBe("PENDING");
  });

  test("follows the board's rules, with room for 3 MB", () => {
    expect(errorsOf({ explainer: "just text" })).toEqual(["explainer: must be a complete HTML document (start with <!doctype html> or <html>)"]);
    expect(errorsOf({ explainer: "<html><script>sessionStorage.a=1</script></html>" })).toEqual([
      "explainer: must not use localStorage, sessionStorage or cookies (they do not work inside the sandbox)",
    ]);
    expect(errorsOf({ explainer: `<html>${"x".repeat(2_000_000)}</html>` })).toEqual([]);
    expect(errorsOf({ explainer: `<html>${"x".repeat(3_100_000)}</html>` })).toEqual(["explainer: must be smaller than 3 MB (it is 3.1 MB)"]);
    expect(errorsOf({ board: `<html>${"x".repeat(1_600_000)}</html>` })).toEqual(["board: must be smaller than 1.5 MB (it is 1.6 MB)"]);
  });

  test("can be pasted, read back and removed by staff; removing it keeps READY", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, goodPack());
    await packs.savePastedPart(s.instructor, s.lecture.id, "explainer", PAGE);
    expect((await packs.pastedParts(s.instructor, s.lecture.id)).explainer).toBe(PAGE);
    await packs.deletePackPart(s.instructor, s.lecture.id, "explainer");
    expect((await packs.getPack(s.student, s.lecture.id))?.hasExplainer).toBe(false);
    expect(await status(s.lecture.id)).toBe("READY");
  });

  test("a pack holding only the explanation is removed with it", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { explainer: PAGE }, { partial: true });
    await packs.deletePackPart(s.admin, s.lecture.id, "explainer");
    expect(await db.studyPack.findUnique({ where: { lectureId: s.lecture.id } })).toBeNull();
  });

  test("students can report it", async () => {
    const s = await setup();
    await packs.putPack(s.admin, s.lecture.id, { ...goodPack(), explainer: PAGE });
    await packs.createReport(s.student, { lectureId: s.lecture.id, part: "EXPLAINER", message: "Step 3 drops a minus sign" });
    expect((await packs.listReports(s.admin)).map((r) => r.part)).toEqual(["EXPLAINER"]);
  });
});

const cookieFor = async (userId: string) => `sh_session=${await createSession(userId)}`;
const getExplainer = (lectureId: string, cookie?: string) =>
  explainerRoute(new Request(`http://localhost:3000/api/packs/${lectureId}/explainer`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ lectureId }) });

describe("explanation address (/api/packs/[lectureId]/explainer)", () => {
  test("served sandboxed to a logged-in student; 401 without login; 404 for a hidden lecture or none", async () => {
    const s = await setup();
    const cookie = await cookieFor(s.student.id);
    expect((await getExplainer(s.lecture.id, cookie)).status).toBe(404);
    await packs.putPack(s.admin, s.lecture.id, { explainer: PAGE }, { partial: true });
    const response = await getExplainer(s.lecture.id, cookie);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(PAGE);
    expect(response.headers.get("content-security-policy")).toBe("sandbox allow-scripts allow-popups");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await getExplainer(s.lecture.id)).status).toBe(401);
    await db.lecture.update({ where: { id: s.lecture.id }, data: { published: false } });
    expect((await getExplainer(s.lecture.id, cookie)).status).toBe(404);
    expect((await getExplainer(s.lecture.id, await cookieFor(s.instructor.id))).status).toBe(200);
  });
});

describe("tools/render-math.mjs", () => {
  const SOURCE = [
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"></head><body>',
    "<p>المحاثة $L=\\frac{n^2}{\\mathcal R}$ تقل مع الفجوة.</p>",
    "<div>$$\\boxed{E=b\\,m\\,\\omega_r\\sin(m\\omega_r t)}$$</div>",
    "<p>السعر \\$5 و $a &lt; b$</p>",
    '<script>const label = "$x$";</script><code>$y$</code>',
    "</body></html>",
  ].join("\n");

  test("renders inline and display maths left-to-right, and leaves scripts, code and plain dollars alone", () => {
    const { html, inline, display } = renderMath(SOURCE);
    expect([inline, display]).toEqual([2, 1]);
    expect(html).toContain('<span class="math" dir="ltr"><span class="katex">');
    expect(html).toContain('<span class="math math-display" dir="ltr"><span class="katex-display">');
    expect(html).toContain('const label = "$x$";');
    expect(html).toContain("<code>$y$</code>");
    expect(html).toContain("السعر &#36;5");
    expect(html).toContain('<style id="katex-inline">');
    expect(html).toMatch(/@font-face\{[^}]*font-family:KaTeX_Main;[^}]*src:url\(data:font\/woff2;base64,/);
    expect(html).toContain("KaTeX_Caligraphic"); // \mathcal is used
    expect(html).not.toMatch(/@font-face\{[^}]*KaTeX_Fraktur/); // \mathfrak is not
    expect(html).not.toMatch(/url\(fonts\//); // nothing to fetch inside the sandbox
    expect(validatePack({ explainer: html }, { partial: true }).ok).toBe(true);
  });

  test("goes back to its source, and rendering twice changes nothing", () => {
    const once = renderMath(SOURCE).html;
    expect(renderMath(once).html).toBe(once);
    const back = unrenderMath(once);
    expect(back).toContain("$L=\\frac{n^2}{\\mathcal R}$");
    expect(back).toContain("$$\\boxed{E=b\\,m\\,\\omega_r\\sin(m\\omega_r t)}$$");
    expect(back).toContain("$a &lt; b$");
    expect(back).not.toContain("katex");
  });

  test("on an Arabic page, keeps a formula and its unit, signed numbers and units left-to-right", () => {
    const rtl = (body: string) => `<html lang="ar" dir="rtl"><head></head><body>${body}</body></html>`;
    const page = isolateNumbers(rtl("<p>عند $p=100$ kPa، و $T=20\\,^\\circ$C، من −20 إلى +400 °C، والسُمك 50 mm و $5\\ \\mu$V.</p>"));
    expect(page).toContain('<span class="nu nw" dir="ltr">$p=100$ kPa</span>');
    expect(page).toContain("$T=20\\,^\\circ\\text{C}$");
    expect(page).toContain('<span class="nu nw" dir="ltr">−20</span>');
    expect(page).toContain('<span class="nu nw" dir="ltr">+400 °C</span>');
    expect(page).toContain('<span class="nu nw" dir="ltr">50 mm</span>');
    expect(page).toContain("$5\\ \\mu\\text{V}$");
    expect(isolateNumbers(page)).toBe(page);
    // ranges and compound units stay whole; a unit on its own does not turn round
    const units = isolateNumbers(rtl("<p>من 0–10 V، وحساسية 0.04 mV/°C، وتدفق 11.0 m³/h، و $K_I=0.1$ لكل °C.</p>"));
    expect(units).toContain('<span class="nu nw" dir="ltr">0–10 V</span>');
    expect(units).toContain('<span class="nu nw" dir="ltr">0.04 mV/°C</span>');
    expect(units).toContain('<span class="nu nw" dir="ltr">11.0 m³/h</span>');
    expect(units).toContain('لكل <span class="nu nw" dir="ltr">°C</span>.');
    expect(isolateNumbers(units)).toBe(units);
    // plain numbers, tags, scripts, menus and figures are left alone
    const kept = rtl('<p class="x2">الشريحة 42 و [8.44] والشرائح 41–51</p><select><option>10 Hz</option></select><output>0 kPa</output><svg><text>5 V</text></svg><script>let v="5 V";</script>');
    expect(isolateNumbers(kept)).toBe(kept);
    // the rendered page keeps the spans, renders the same twice, and is not touched on an English page
    const once = renderMath(rtl("<p>عند $100$ kPa</p>")).html;
    expect(once).toMatch(/<span class="nu nw" dir="ltr"><!--tex:100--><span class="math" dir="ltr">[\s\S]*?<\/span><!--\/tex--> kPa<\/span>/);
    expect(renderMath(once).html).toBe(once);
    expect(unrenderMath(once)).toBe(rtl("<p>عند $100$ kPa</p>")); // the source stays as written
    expect(renderMath('<html dir="ltr"><head></head><body><p>at $100$ kPa</p></body></html>').html).not.toContain('class="nu');
  });

  test("refuses Arabic inside a formula and maths KaTeX cannot read, naming the line", () => {
    expect(() => renderMath("<head></head>\n<p>$x = قيمة$</p>")).toThrow(/line 2: Arabic text inside a formula/);
    expect(() => renderMath("<head></head>\n\n<p>$\\frac{1}{$</p>")).toThrow(/line 3: KaTeX cannot read/);
    expect(() => renderMath("<p>$x$</p>")).toThrow(/no <\/head>/);
  });
});
