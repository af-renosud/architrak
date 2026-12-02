---
name: Gemini per-call timeout classification
description: Why provider SDK timeouts must never be passed alongside our own per-call timer
---
Rule: cancel Gemini calls only through our own AbortSignal (`{ signal }`), never by also
passing the SDK a `timeout` (per request or in getGenerativeModel request options).
Any provider "abort" error is a retryable deadline, not an outage.

**Why:** with both timers set to the same limit, the SDK fired first and threw
`GoogleGenerativeAIAbortError`, which got classified "provider_unavailable" and
non-transient. So there was no retry and no OpenAI fallback, and a scanned situation invoice
(gemini-2.5-pro needed more than 60s) parked with a false "AI provider unavailable" message
(2026-12-02). gpt-4o read the same scan in seconds.

**How to apply:** Gemini extraction calls get a longer per-call limit (2.5 Pro reasons
first). A deadline is not retried on Gemini, so the remaining 8-minute budget is left
for the OpenAI fallback. Scanned copier PDFs have no text layer, so text-layer
cross-checks give no help on them.
