// A board is shown with `srcdoc`, whose links resolve against the lecture page's address: a plain
// `#section` link would load the whole site inside the frame (refused, "This page couldn't load").
import { describe, expect, test } from "vitest";
import { BOARD_LINK_SCRIPT, withInPageLinks } from "@/lib/boardFrame";

describe("in-page links on a board", () => {
  test("the link script goes inside <head>, so the page stays in standards mode", () => {
    const html = withInPageLinks('<!doctype html>\n<html lang="ar"><head><meta charset="utf-8"></head><body><a href="#x">x</a></body></html>');
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain(`<head><script>${BOARD_LINK_SCRIPT}</script><meta charset="utf-8">`);
  });

  test("without <head> it goes right after <html>, or after the doctype", () => {
    expect(withInPageLinks("<!DOCTYPE html><html dir=\"rtl\"><body></body></html>")).toBe(`<!DOCTYPE html><html dir="rtl"><script>${BOARD_LINK_SCRIPT}</script><body></body></html>`);
    expect(withInPageLinks("<!doctype html><body></body>")).toBe(`<!doctype html><script>${BOARD_LINK_SCRIPT}</script><body></body>`);
    expect(withInPageLinks("<p>hi</p>")).toBe(`<script>${BOARD_LINK_SCRIPT}</script><p>hi</p>`);
  });

  test("the script handles # links itself and leaves other links alone", () => {
    expect(BOARD_LINK_SCRIPT).toContain("preventDefault");
    expect(BOARD_LINK_SCRIPT).toContain("scrollIntoView");
    expect(BOARD_LINK_SCRIPT).toContain('a[href^="#"]');
  });
});
