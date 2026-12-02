---
name: Gemini per-call timeout misclassified
description: Why a slow Gemini extraction parks as "provider unavailable" with no retry or OpenAI fallback
---
The Gemini SDK is given the same `timeout` as our own per-call race timer. The SDK's
own timer fires first and throws `GoogleGenerativeAIAbortError` ("Request aborted when
fetching …"), not our `ExtractionResponseError("deadline")`. That message matches neither
the transient regex nor the deadline regex, so it is classified `provider_unavailable`,
transient=false: no retry, no OpenAI fallback, the intake doc parks after exactly ~60s.

Seen 2026-12-02 on a scanned 2-page situation invoice (photocopier PDF, no text layer)
with gemini-2.5-pro. The scan itself is readable (gpt-4o read it in 3s).

Also seen the same day: the shared GEMINI_API_KEY returned 402 "prepayment credits
depleted" from dev. A 402 is classified provider_billing and does fall back to OpenAI.

**How to apply:** treat SDK abort errors as deadline/transient; a fixed 60s per call is
too short for gemini-2.5-pro on dense scanned pages. Scanned PDFs have no text layer,
so text-layer completeness/SIRET cross-checks get no help on them.
