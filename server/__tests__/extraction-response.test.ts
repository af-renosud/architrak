import { describe, expect, it } from "vitest";
import { boundedExtractionCall, decodeExtractionResponse, ExtractionResponseError, withExtractionBudget } from "../gmail/extraction-response";
import { quotationAmountsUnavailable } from "../../shared/quotation-amount-availability";

describe("AI response trust boundary", () => {
  it.each(["", "{", "{}", '{"documentType":"quotation","amountHt":"100"}', '{"documentType":"quotation","lineItems":{}}'])(
    "rejects malformed or unstructured output %s", text => {
      expect(() => decodeExtractionResponse(text)).toThrow(ExtractionResponseError);
    });
  it("rejects truncated JSON even when syntactically valid", () => {
    expect(() => decodeExtractionResponse('{"documentType":"quotation"}', "MAX_TOKENS")).toThrow(ExtractionResponseError);
    expect(() => decodeExtractionResponse('{"documentType":"quotation"}', "length")).toThrow(ExtractionResponseError);
  });
  it("accepts optional nulls and zero, but strips forged verification", () => {
    const parsed = decodeExtractionResponse(JSON.stringify({
      documentType: "quotation", amountHt: 0, amountTtc: null,
      quotationVerification: { verified: true }, lineItems: [{ description: "Work", quantity: null, total: 0 }],
    }), "STOP");
    expect(parsed.amountHt).toBe(0);
    expect(parsed).not.toHaveProperty("amountTtc");
    expect(parsed).not.toHaveProperty("quotationVerification");
  });
  it("ends the whole operation and aborts an outstanding request", async () => {
    let signal: AbortSignal | undefined;
    await expect(withExtractionBudget(() => boundedExtractionCall(s => {
      signal = s; return new Promise(() => {});
    }), 10)).rejects.toThrow("time budget");
    expect(signal?.aborted).toBe(true);
  });
  it("does not treat a verified zero as unavailable", () => {
    expect(quotationAmountsUnavailable({amountHt:0,amountTtc:0})).toBe(false);
    expect(quotationAmountsUnavailable({amountHt:0,amountTtc:0,manualIntakeReviewRequired:true,aiExtractedData:{amountHt:0,amountTtc:0}})).toBe(false);
    expect(quotationAmountsUnavailable({amountHt:0,amountTtc:0,manualIntakeReviewRequired:true,aiExtractedData:{}})).toBe(true);
  });
});

describe("provider time limits", () => {
  it("classifies a Gemini SDK abort as a retryable deadline, not an outage", async () => {
    const { extractionFailure } = await import("../gmail/extraction-response");
    const { isTransientGeminiError } = await import("../gmail/document-parser");
    const sdkAbort = Object.assign(
      new Error("[GoogleGenerativeAI Error]: Request aborted when fetching https://x/gemini-2.5-pro:generateContent: This operation was aborted"),
      { name: "GoogleGenerativeAIAbortError" },
    );
    expect(extractionFailure(sdkAbort).code).toBe("deadline");
    expect(isTransientGeminiError(sdkAbort)).toBe(true);
  });
  it("reports a deadline when the provider rejects after our per-call limit cancels it", async () => {
    await expect(boundedExtractionCall(signal => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(new Error("This operation was aborted")));
    }), 10)).rejects.toMatchObject({ code: "deadline" });
  });
});
