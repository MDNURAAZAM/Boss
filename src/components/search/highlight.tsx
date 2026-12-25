import { Fragment } from "react";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Highlights query terms in plain text. Output is React text nodes, so it is XSS-safe. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const terms = Array.from(new Set(query.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter((t) => t.length > 0)));
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.sort((a, b) => b.length - a.length).map(escapeRe).join("|")})`, "giu");
  const parts = text.split(re);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="hl">
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
