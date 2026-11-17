"use client";

import { Fragment } from "react";
import { parsePostText } from "@/lib/postFormat";
import { MathText } from "../Math";
import { jumpTo } from "../studyBus";

/**
 * A post's text: bold, italic, code, maths, and `12:34` / `p.14` as buttons that move the
 * lecture's recording or slides. Nothing the user wrote is inserted as HTML.
 */
export function PostText({ text, mediaId, documentId }: { text: string; mediaId: string | null; documentId: string | null }) {
  return (
    <p dir="auto" className="break-words">
      {parsePostText(text).map((token, index) => {
        switch (token.kind) {
          case "break":
            return <br key={index} />;
          case "bold":
            return <strong key={index}>{token.value}</strong>;
          case "italic":
            return <em key={index}>{token.value}</em>;
          case "code":
            return <code key={index} dir="ltr" className="rounded bg-bg px-1 font-mono text-sm">{token.value}</code>;
          case "math":
            return <MathText key={index} text={`$${token.value}$`} />;
          case "time":
            return mediaId ? (
              <button key={index} type="button" dir="ltr" className="text-accent underline" onClick={() => jumpTo({ resourceId: mediaId, timeSec: token.seconds })}>
                {token.value}
              </button>
            ) : <Fragment key={index}>{token.value}</Fragment>;
          case "page":
            return documentId ? (
              <button key={index} type="button" className="text-accent underline" onClick={() => jumpTo({ resourceId: documentId, page: token.page })}>
                {token.value}
              </button>
            ) : <Fragment key={index}>{token.value}</Fragment>;
          default:
            return <Fragment key={index}>{token.value}</Fragment>;
        }
      })}
    </p>
  );
}
