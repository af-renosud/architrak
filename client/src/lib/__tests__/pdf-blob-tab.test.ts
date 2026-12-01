// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showPdfInTab } from "../pdf-blob-tab";

describe("showPdfInTab", () => {
  const revoke = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => "blob:test/123");
    URL.revokeObjectURL = revoke;
    revoke.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("keeps the PDF URL valid while the tab stays open, so the viewer's download works", () => {
    const tab = { closed: false, location: { href: "" } } as unknown as Window;
    showPdfInTab(new Blob(["%PDF"]), "doc.pdf", tab);
    expect(tab.location.href).toBe("blob:test/123");
    vi.advanceTimersByTime(30 * 60 * 1000);
    expect(revoke).not.toHaveBeenCalled();
    (tab as unknown as { closed: boolean }).closed = true;
    vi.advanceTimersByTime(5_000);
    expect(revoke).toHaveBeenCalledWith("blob:test/123");
  });

  it("downloads with the file name when the popup was blocked", () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    showPdfInTab(new Blob(["%PDF"]), "facture-12.pdf", null);
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("facture-12.pdf");
    click.mockRestore();
  });
});
