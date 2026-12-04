// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { LinkifiedText, splitLinks } from "../linkified-text";

describe("splitLinks", () => {
  it("links a Gmail deep link and keeps the surrounding text", () => {
    const url = "https://mail.google.com/mail/#search/rfc822msgid:PR0P264MB2773%40PR0P264MB2773.PROD.OUTLOOK.COM";
    expect(splitLinks(`email: ${url}`)).toEqual([
      { kind: "text", value: "email: " },
      { kind: "link", value: url, href: url },
    ]);
  });

  it("drops trailing sentence punctuation and prefixes www. links", () => {
    expect(splitLinks("See www.example.com/a, then (https://x.fr/b).")).toEqual([
      { kind: "text", value: "See " },
      { kind: "link", value: "www.example.com/a", href: "https://www.example.com/a" },
      { kind: "text", value: ", then (" },
      { kind: "link", value: "https://x.fr/b", href: "https://x.fr/b" },
      { kind: "text", value: ")." },
    ]);
  });

  it("keeps a balanced closing parenthesis inside the link", () => {
    const url = "https://en.wikipedia.org/wiki/Lot_(construction)";
    expect(splitLinks(`${url}.`)[0]).toEqual({ kind: "link", value: url, href: url });
  });

  it("does not link non-web schemes", () => {
    expect(splitLinks("javascript:alert(1)")).toEqual([{ kind: "text", value: "javascript:alert(1)" }]);
  });
});

describe("LinkifiedText", () => {
  it("renders links opening in a new tab", () => {
    render(<p><LinkifiedText text="Doc: https://example.com/x" /></p>);
    const link = screen.getByRole("link", { name: "https://example.com/x" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });
});
