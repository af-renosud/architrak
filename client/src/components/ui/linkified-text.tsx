import { Fragment, type MouseEvent } from "react";

// http(s):// or www. links, stopping at whitespace and angle brackets.
const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
// Sentence punctuation that commonly trails a pasted link but isn't part of it.
const TRAILING = /[.,;:!?)\]}'"»]+$/;

export type TextSegment = { kind: "text"; value: string } | { kind: "link"; value: string; href: string };

export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  const pattern = new RegExp(URL_PATTERN.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const start = match.index;
    let url = match[0];
    const trailing = url.match(TRAILING)?.[0] ?? "";
    url = url.slice(0, url.length - trailing.length);
    // Keep a closing parenthesis that balances one inside the link (e.g. Wikipedia URLs).
    const opens = (url.match(/\(/g) ?? []).length;
    const closes = (url.match(/\)/g) ?? []).length;
    if (trailing.startsWith(")") && opens > closes) url += ")";
    if (!url) continue;
    if (start > last) segments.push({ kind: "text", value: text.slice(last, start) });
    segments.push({ kind: "link", value: url, href: /^www\./i.test(url) ? `https://${url}` : url });
    last = start + url.length;
  }
  if (last < text.length) segments.push({ kind: "text", value: text.slice(last) });
  return segments;
}

const stop = (event: MouseEvent) => event.stopPropagation();

/** Plain text with web addresses rendered as clickable links (new tab). */
export function LinkifiedText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return <>{splitLinks(text).map((segment, index) => segment.kind === "text"
    ? <Fragment key={index}>{segment.value}</Fragment>
    : <a key={index} href={segment.href} target="_blank" rel="noopener noreferrer" onClick={stop}
        className="break-all text-primary underline underline-offset-2 hover:opacity-80">{segment.value}</a>)}</>;
}
