/**
 * Show a fetched PDF in a browser tab.
 *
 * The tab displays a `blob:` URL that belongs to this page. The browser's PDF
 * viewer re-reads that URL when the user clicks its Download or Print button,
 * so it must stay valid for as long as the tab is open. Revoking it on a short
 * timer made downloads fail ("Network error") once the timer had passed.
 * We therefore release it only after the tab is closed (or when this page is
 * unloaded, which the browser does by itself).
 */

const CLOSED_POLL_MS = 5_000;
// Safety cap for a tab whose state can no longer be read.
const MAX_LIFETIME_MS = 12 * 60 * 60 * 1000;

/** Open the tab synchronously inside the click, before any await. */
export function openPendingTab(): Window | null {
  return window.open("", "_blank");
}

export function showPdfInTab(blob: Blob, filename: string, tab: Window | null): void {
  const blobUrl = URL.createObjectURL(blob);
  if (tab && !tab.closed) {
    tab.location.href = blobUrl;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      let closed = true;
      try {
        closed = tab.closed;
      } catch {
        closed = true;
      }
      if (closed || Date.now() - startedAt > MAX_LIFETIME_MS) {
        window.clearInterval(timer);
        URL.revokeObjectURL(blobUrl);
      }
    }, CLOSED_POLL_MS);
    return;
  }
  // Popup blocked — download directly with a proper file name.
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
