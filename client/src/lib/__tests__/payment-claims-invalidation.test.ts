import { afterEach, describe, expect, it } from "vitest";
import { apiRequest, queryClient } from "../queryClient";

describe("To certify list freshness", () => {
  afterEach(() => queryClient.clear());

  it("marks every payment-claims list stale after any successful mutation", async () => {
    const empty = { groups: [], totals: { toCheck: 0, checked: 0 } };
    queryClient.setQueryData(["/api/payment-claims"], empty);
    queryClient.setQueryData(["/api/payment-claims?projectId=9"], empty);
    queryClient.setQueryData(["/api/certificats/unsent"], []);

    // e.g. approving an invoice or creating a certificate
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => ({ ok: true }),
    });
    await mutation.execute(undefined);

    const state = (key: string) => queryClient.getQueryState([key])?.isInvalidated;
    expect(state("/api/payment-claims")).toBe(true);
    expect(state("/api/payment-claims?projectId=9")).toBe(true);
    expect(state("/api/certificats/unsent")).toBe(false);
  });

  it("refreshes after a direct write outside a mutation (bulk actions, chained creation)", async () => {
    queryClient.setQueryData(["/api/payment-claims"], { groups: [], totals: { toCheck: 0, checked: 0 } });
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch;
    try {
      await apiRequest("GET", "/api/invoices/1");
      expect(queryClient.getQueryState(["/api/payment-claims"])?.isInvalidated).toBe(false);
      await apiRequest("POST", "/api/invoices/1/discard", { reason: "x" });
      expect(queryClient.getQueryState(["/api/payment-claims"])?.isInvalidated).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not refresh after a failed mutation", async () => {
    queryClient.setQueryData(["/api/payment-claims"], { groups: [], totals: { toCheck: 0, checked: 0 } });
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => { throw new Error("refused"); },
    });
    await expect(mutation.execute(undefined)).rejects.toThrow("refused");
    expect(queryClient.getQueryState(["/api/payment-claims"])?.isInvalidated).toBe(false);
  });
});
