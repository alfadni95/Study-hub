import { expect, test } from "vitest";
import ar from "@/i18n/ar.json";
import en from "@/i18n/en.json";

const keys = (o: object, p = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`]));

test("Arabic and English have exactly the same message keys", () => {
  expect(keys(ar).sort()).toEqual(keys(en).sort());
});
