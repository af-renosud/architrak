import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import http from "http";
import express from "express";
import type { AddressInfo } from "net";
import { db } from "../db";
import {
  certificats,
  certificatSources,
  projects,
  contractors,
  marches,
  devis,
  invoices,
} from "@shared/schema";
import { eq, inArray } from "drizzle-orm";
import certificatsRouter from "../routes/certificats";
import { errorHandler } from "../middleware/error-handler";

/**
 * Task #874 — this-period manual entry and invoice certification chain from
 * the latest prior progress certificat. Two accounting guarantees:
 *
 *  - a paid deposit recovered on one certificat stays recovered: the next
 *    certificat never pays it back (expected values, not path equivalence);
 *  - the chain is ordered by issue date, so period entries refuse undated
 *    priors, a missing issue date, or backdating before the latest prior.
 */

vi.mock("../auth/middleware", () => ({
  requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

let projectId: number;
let contractorId: number;
let devisId: number;
let server: http.Server;
let base: string;

async function post(path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function get(path: string) {
  const res = await fetch(`${base}${path}`);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const REASON = "Test: no contractor invoice is available for this period.";

function periodBody(amount: string, dateIssued: string | null) {
  return {
    contractorId,
    contextDevisId: devisId,
    dateIssued,
    totalWorksAmount: amount,
    totalWorksAmountBasis: "ht",
    totalWorksEntry: "period",
    pvMvAdjustment: "0.00",
    status: "draft",
    manualExceptionReason: REASON,
  };
}

function previewBody(amount: string) {
  const { dateIssued: _d, status: _s, manualExceptionReason: _r, ...rest } = periodBody(amount, null);
  return rest;
}

async function clearCerts() {
  const rows = await db
    .select({ id: certificats.id })
    .from(certificats)
    .where(eq(certificats.projectId, projectId));
  if (rows.length) {
    await db
      .delete(certificatSources)
      .where(inArray(certificatSources.certificatId, rows.map((r) => r.id)));
  }
  await db.delete(certificats).where(eq(certificats.projectId, projectId));
}

beforeAll(async () => {
  const suffix = Date.now();
  const [p] = await db
    .insert(projects)
    .values({ code: `T874-${suffix}`, name: "Period chain test", clientName: "Test Client", status: "active" })
    .returning();
  projectId = p.id;
  const [c] = await db
    .insert(contractors)
    .values({ name: `T874 Contractor ${suffix}`, iban: "FR7630006000011234567890189" })
    .returning();
  contractorId = c.id;
  await db.insert(marches).values({
    projectId,
    contractorId,
    totalHt: "20000.00",
    totalTtc: "24000.00",
    retenueGarantiePercent: "5.00",
  });
  const [d] = await db
    .insert(devis)
    .values({
      projectId,
      contractorId,
      devisCode: "T874.A",
      descriptionFr: "Devis period chain",
      amountHt: "10000.00",
      amountTtc: "12000.00",
      signOffStage: "client_signed_off",
      status: "confirmed",
      acompteAmountHt: "200.00",
      acompteState: "paid",
    })
    .returning();
  devisId = d.id;

  const app = express();
  app.use(express.json());
  app.use(certificatsRouter);
  app.use(errorHandler);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await clearCerts();
  await db.delete(invoices).where(eq(invoices.projectId, projectId));
  await db.delete(marches).where(eq(marches.projectId, projectId));
  await db.delete(devis).where(eq(devis.projectId, projectId));
  await db.delete(contractors).where(eq(contractors.id, contractorId));
  await db.delete(projects).where(eq(projects.id, projectId));
});

describe("Task #874 — period-entry chain", () => {
  it("keeps a recovered deposit recovered across two manual periods", async () => {
    await clearCerts();
    // Period 1: 1000 works − 50 holdback − 200 deposit recovered = 750.
    const first = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01"));
    expect(first.status).toBe(201);
    expect(first.body.totalWorksHt).toBe("1000.00");
    expect(first.body.periodAcompteRecoupment).toBe("200.00");
    expect(first.body.netToPayHt).toBe("750.00");

    // Period 2: total 2000 − 100 holdback − 950 already certified = 950.
    const preview = await post(`/api/projects/${projectId}/certificats/manual-preview`, previewBody("1000.00"));
    expect(preview.status).toBe(200);
    expect(preview.body.works.period.priorNetCertifiedHt).toBe("950.00");
    expect(preview.body.deductions.periodAcompteRecoupment).toBe("0.00");
    expect(preview.body.deductions.netToPayHt).toBe("950.00");

    const second = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-11-01"));
    expect(second.status).toBe(201);
    expect(second.body.totalWorksHt).toBe("2000.00");
    expect(second.body.previousPayments).toBe("950.00");
    expect(second.body.netToPayHt).toBe("950.00");
    // Over both certificats: 750 + 950 + 200 deposit = 1900 = 2000 − 5%.
  });

  it("keeps a recovered deposit recovered when the next certificat comes from an invoice", async () => {
    await clearCerts();
    const first = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01"));
    expect(first.status).toBe(201);
    expect(first.body.netToPayHt).toBe("750.00");

    const [inv] = await db
      .insert(invoices)
      .values({
        devisId,
        contractorId,
        projectId,
        invoiceNumber: `T874-INV-${Date.now()}`,
        amountHt: "1000.00",
        tvaAmount: "200.00",
        amountTtc: "1200.00",
        status: "approved",
      })
      .returning();
    try {
      const preview = await get(`/api/invoices/${inv.id}/certificat-preview`);
      expect(preview.status).toBe(200);
      expect(preview.body.derivation.totalWorksHt).toBe("2000.00");
      expect(preview.body.derivation.previousPayments).toBe("950.00");
      expect(preview.body.deductions.netToPayHt).toBe("950.00");
    } finally {
      await db.delete(invoices).where(eq(invoices.id, inv.id));
    }
  });

  it("refuses a period entry without an issue date or backdated before the latest prior", async () => {
    await clearCerts();
    const first = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01"));
    expect(first.status).toBe(201);

    const undated = await post(`/api/projects/${projectId}/certificats`, periodBody("500.00", null));
    expect(undated.status).toBe(400);
    expect(undated.body.code).toBe("PERIOD_ENTRY_DATE_REQUIRED");

    const backdated = await post(`/api/projects/${projectId}/certificats`, periodBody("500.00", "2026-09-01"));
    expect(backdated.status).toBe(409);
    expect(backdated.body.code).toBe("PERIOD_ENTRY_BACKDATED");
    expect(backdated.body.certificateRef).toBe(first.body.certificateRef);

    const rows = await db.select({ id: certificats.id }).from(certificats).where(eq(certificats.projectId, projectId));
    expect(rows).toHaveLength(1);
  });

  it("refuses a period entry without a quotation, so concurrent requests cannot fork the chain", async () => {
    await clearCerts();
    const first = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01"));
    expect(first.status).toBe(201);
    const { contextDevisId: _omit, ...contextless } = periodBody("1000.00", "2026-11-01");
    const { contextDevisId: _omitPreview, ...contextlessPreview } = previewBody("1000.00");
    const [a, b, preview] = await Promise.all([
      post(`/api/projects/${projectId}/certificats`, contextless),
      post(`/api/projects/${projectId}/certificats`, contextless),
      post(`/api/projects/${projectId}/certificats/manual-preview`, contextlessPreview),
    ]);
    for (const response of [a, b, preview]) {
      expect(response.status).toBe(400);
      expect(
        (response.body.issues as Array<{ path: string }>).some((issue) => issue.path === "contextDevisId"),
      ).toBe(true);
    }
    const rows = await db.select({ id: certificats.id }).from(certificats).where(eq(certificats.projectId, projectId));
    expect(rows).toHaveLength(1);
  });

  it("chains two concurrent quotation-context period entries one after the other", async () => {
    await clearCerts();
    const [a, b] = await Promise.all([
      post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01")),
      post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01")),
    ]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const [earlier, later] = [a.body, b.body].sort((x, y) => x.id - y.id);
    expect(earlier.totalWorksHt).toBe("1000.00");
    expect(earlier.periodAcompteRecoupment).toBe("200.00");
    expect(later.totalWorksHt).toBe("2000.00");
    // The €200 deposit is recovered once across both certificats.
    expect(later.periodAcompteRecoupment).toBe("0.00");
    expect(later.previousPayments).toBe("950.00");
    expect(later.netToPayHt).toBe("950.00");
  });

  it("refuses to chain onto an undated prior instead of silently skipping it", async () => {
    await clearCerts();
    const dated = await post(`/api/projects/${projectId}/certificats`, periodBody("1000.00", "2026-10-01"));
    expect(dated.status).toBe(201);
    // A legacy undated progress certificat issued after the dated one.
    const [legacy] = await db
      .insert(certificats)
      .values({
        projectId,
        contractorId,
        certificateRef: "C-LEGACY",
        totalWorksHt: "1500.00",
        netToPayHt: "0.00",
        tvaAmount: "0.00",
        netToPayTtc: "0.00",
        status: "draft",
      })
      .returning();

    const preview = await post(`/api/projects/${projectId}/certificats/manual-preview`, previewBody("500.00"));
    expect(preview.status).toBe(409);
    expect(preview.body.code).toBe("PERIOD_ENTRY_UNDATED_PRIOR");
    expect(preview.body.certificateRef).toBe(legacy.certificateRef);

    const created = await post(`/api/projects/${projectId}/certificats`, periodBody("500.00", "2026-11-01"));
    expect(created.status).toBe(409);
    expect(created.body.code).toBe("PERIOD_ENTRY_UNDATED_PRIOR");
  });
});
