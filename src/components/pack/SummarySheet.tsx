import type { ReactNode } from "react";
import { MathText } from "@/components/Math";

/**
 * The general summary («ملخص عام»): `## ` lines are topic headings, `- ` lines bullets, other lines
 * paragraphs, `$...$` maths. Everything is text; nothing in it is read as HTML.
 */
export function SummarySheet({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: { key: number; text: string }[] = [];
  const flush = () => {
    if (bullets.length === 0) return;
    blocks.push(
      <ul key={`list-${bullets[0].key}`} className="list-disc space-y-1 ps-5">
        {bullets.map((bullet) => (
          <li key={bullet.key}><MathText text={bullet.text} /></li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  text.split("\n").forEach((raw, index) => {
    const line = raw.trim();
    if (line.startsWith("- ")) return void bullets.push({ key: index, text: line.slice(2) });
    flush();
    if (!line) return;
    if (line.startsWith("## ")) blocks.push(<h3 key={index} className="pt-2 font-semibold"><MathText text={line.slice(3)} /></h3>);
    else blocks.push(<p key={index}><MathText text={line} /></p>);
  });
  flush();
  return <div className="space-y-2 text-sm" data-sheet>{blocks}</div>;
}
