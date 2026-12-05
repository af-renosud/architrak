import { describe, expect, it } from "vitest";
import { canSendCertificat, certificatDisplayStatus } from "../certificat-delivery";

describe("certificatDisplayStatus", () => {
  it("shows retired Ready rows as Draft and leaves other statuses alone", () => {
    expect(certificatDisplayStatus("ready")).toBe("draft");
    for (const status of ["draft", "sent", "paid", "superseded"]) {
      expect(certificatDisplayStatus(status)).toBe(status);
    }
  });

  it("offers Send only until delivery evidence exists", () => {
    expect(canSendCertificat({ status: "draft", sentAt: null, sentToEmail: null })).toBe(true);
    expect(canSendCertificat({ status: "ready", sentAt: null, sentToEmail: null })).toBe(true);
    expect(canSendCertificat({ status: "sent", sentAt: null, sentToEmail: null })).toBe(true);
    expect(canSendCertificat({ status: "sent", sentAt: "2026-12-05T12:00:00Z", sentToEmail: "c@example.com" })).toBe(false);
    expect(canSendCertificat({ status: "paid", sentAt: null, sentToEmail: null })).toBe(false);
  });
});
