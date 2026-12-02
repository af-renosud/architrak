---
name: Gemini extraction call behaviour
description: Timeouts, response schemas and keys for Gemini document extraction; read before touching parseWithGemini
---
Rules:
1. Cancel Gemini calls only through our own AbortSignal (`{ signal }`). Never also pass the SDK a
   `timeout`. Any provider "abort" error is a retryable deadline, not an outage.
2. Main document extraction uses JSON mode WITHOUT a Gemini `responseSchema`. The zod decoder is
   the trust boundary, the same as on the OpenAI path.
3. A Gemini `responseSchema` whose properties are all optional lets models return near-empty
   objects (`{documentType, tvaRate}`) that decode as a "successful" parse. Any Gemini schema
   must list its fields in `required` (and use nullable for absent values).

**Why:** measured 2026-12-02 on three documents. gemini-2.5-pro + the extraction schema never
answered within 230s, even on a simple 4-page devis. Without the schema it answered correctly
in 12–50s, with line counts matching earlier extractions. gemini-2.5-flash + the schema
returned near-empty JSON in about 2s; adding `required` fixed it. The SDK's own timer threw
GoogleGenerativeAIAbortError, which was misclassified as "provider_unavailable", so no OpenAI
fallback ran.

**Keys:** the old GEMINI_API_KEY secret belongs to a Google project the owner cannot access, whose
prepaid credit is exhausted. Replacing that secret did not take effect; the app prefers
GEMINI_API_KEY_ARCHI_OUVRO (ARCHI-OUVRO project). Check which project a key bills to through an
API-key error from a disabled Google API (the reply names the consumer project number).
