import katex from "katex";

/**
 * Plain text with `$...$` maths. Text is escaped by React; only KaTeX's own output is
 * inserted as HTML. Direction is detected per paragraph.
 */
export function MathText({ text, className = "" }: { text: string; className?: string }) {
  const parts = text.split(/(\$[^$\n]+\$)/g);
  return (
    <span dir="auto" className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, index) =>
        part.length > 2 && part.startsWith("$") && part.endsWith("$") ? (
          <span
            key={index}
            dir="ltr"
            dangerouslySetInnerHTML={{ __html: katex.renderToString(part.slice(1, -1), { throwOnError: false, output: "html" }) }}
          />
        ) : (
          part
        ),
      )}
    </span>
  );
}
