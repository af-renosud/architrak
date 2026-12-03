import { describe, it, expect, vi } from "vitest";
import { evaluateFinancialPdf, classifyInboxKind, emailNeedsAttention, emailVisibleByDefault } from "../../shared/email-financial-gate";
import { triageFinancialPdf, emailBodyText } from "../gmail/financial-pdf-triage";

const projects = [
  { id: 1, name: "Villa Martin", clientName: "Jean Martin", code: "123" },
  { id: 2, name: "Maison Durand", clientName: "Alice Durand", code: "456" },
];

// Shapes taken from real documents that reached the old intake (names changed).
const VENIER_SITUATION = "VENIER SAS                        Situation n° 3\nClient : Jean Martin\nChantier : Villa Martin\nRéf. Devis : DV261090\nLot  % avancement  Montant HT\nMaçonnerie  60 %  12 000,00\nTotal HT 12 000,00  TVA 20 %  Total TTC 14 400,00";
const GESTRE_SITUATION_HEADED_FACTURE = "GESTRE ELECTRICITE\nFACTURE N° FC261113\nSituation de travaux n° 2\nMaître d'ouvrage : Alice Durand\nTotal HT 4 500,00 TTC 5 400,00";
const GESTRE_INVOICE = "GESTRE ELECTRICITE\nFACTURE N° FC261020\nSuivant devis n° DV2610\nClient : Alice Durand\nTotal HT 900,00 TVA 180,00 TTC 1 080,00";
const VENIER_DEVIS = "VENIER SAS\nDEVIS N° DV261090\nClient : Jean Martin\nTotal TTC 24 000,00";

describe("inbox gate v5: four kinds, anchored on a live client/project name", () => {
  it("admits the real situation and invoice shapes with Situation > Facture > Devis priority", () => {
    expect(evaluateFinancialPdf(VENIER_SITUATION, "", projects)).toMatchObject({ status: "eligible", kind: "situation", projectId: 1 });
    expect(evaluateFinancialPdf(GESTRE_SITUATION_HEADED_FACTURE, "", projects)).toMatchObject({ status: "eligible", kind: "situation", projectId: 2 });
    expect(evaluateFinancialPdf(GESTRE_INVOICE, "", projects)).toMatchObject({ status: "eligible", kind: "facture", projectId: 2 });
    expect(evaluateFinancialPdf(VENIER_DEVIS, "", projects)).toMatchObject({ status: "eligible", kind: "devis", projectId: 1 });
  });

  it("finds a right-column title and the whole word devis anywhere", () => {
    expect(evaluateFinancialPdf("Contractor company                  Devis en €\nJean Martin\nplan@example.fr\nTotal TTC 120", "", projects).kind).toBe("devis");
    expect(evaluateFinancialPdf("Jean Martin\nObjet du devis\nTotal TTC 120", "", projects).status).toBe("eligible");
    expect(evaluateFinancialPdf("Jean Martin\nDevise EUR\nTotal TTC 120", "", projects).status).toBe("financial_excluded");
  });

  it("admits architect fee invoices and fee payment confirmations, inbound and outbound", () => {
    expect(evaluateFinancialPdf("FACTURE D'HONORAIRES N° 2026-14\nClient : Jean Martin\nTotal TTC 3 600,00", "", projects)).toMatchObject({ status: "eligible", kind: "honoraires" });
    expect(evaluateFinancialPdf("NOTE D'HONORAIRES\nVilla Martin\nMission de maîtrise d'œuvre", "", projects).kind).toBe("honoraires");
    expect(evaluateFinancialPdf("FACTURE N° 42\nHonoraires de conception\nJean Martin\nTTC 1 200", "", projects).kind).toBe("honoraires");
    expect(evaluateFinancialPdf("AVIS DE VIREMENT\nBénéficiaire : cabinet d'architecture\nMotif : honoraires Villa Martin\n3 600,00 EUR", "", projects)).toMatchObject({ status: "eligible", kind: "honoraires", projectId: 1 });
    expect(evaluateFinancialPdf("Confirmation de virement\nJean Martin\nRéférence : honoraires architecte\n1 200 €", "", projects).kind).toBe("honoraires");
  });

  it.each([
    ["our own certificat echoed back", "CERTIFICAT DE PAIEMENT N° C-12\nVilla Martin\nDevis DV261090\nTotal TTC 14 400"],
    ["product sheet", "FICHE TECHNIQUE\nRadiateur 1200 W\nJean Martin\nDevis 42"],
    ["order form", "BON DE COMMANDE N° 7\nJean Martin\nSuivant devis DV42\nTotal TTC 500"],
    ["plan", "PLAN RDC\nVilla Martin\nÉchelle 1:50"],
    ["generic payment screenshot", "Virement émis\nJean Martin\n1 080,00 €\nFacture FC261020"],
    ["signature request", "Demande de signature\nVilla Martin\nDevis DV261090"],
    ["credit note", "AVOIR N° 3\nJean Martin\nTotal TTC -120"],
    ["avenant", "AVENANT N° 1\nJean Martin\nDevis 42"],
  ])("silently ignores a %s", (_label, text) => {
    expect(evaluateFinancialPdf(text, "", projects).status).toBe("financial_excluded");
  });

  it("requires the client or project name inside the PDF, never in the email", () => {
    expect(evaluateFinancialPdf("FACTURE 123\nTotal TTC 120", "Pour Jean Martin", projects)).toMatchObject({ status: "financial_excluded", projectId: null });
    expect(evaluateFinancialPdf("FACTURE 123\nClient : Unrelated Person", "Jean Martin", projects).status).toBe("financial_excluded");
    expect(evaluateFinancialPdf("DEVIS 123\nJean Martine\nHT 100", "", projects).status).toBe("financial_excluded");
    expect(evaluateFinancialPdf("DEVIS 123\nMartin\nHT 100", "", projects).status).toBe("financial_excluded");
  });

  it.each(["Martin Jean", "MARTIN, JEAN", "Martin\nJean"])("accepts surname-first client %s", name => {
    expect(evaluateFinancialPdf(`DEVIS 123\n${name}\nTTC 120`, "", projects)).toMatchObject({ status: "eligible", projectId: 1 });
  });

  it("drops ambiguous or conflicting identities instead of parking them", () => {
    expect(evaluateFinancialPdf("DEVIS 123\nJean Martin\nAlice Durand", "", projects).status).toBe("financial_excluded");
    const duplicate = [...projects, { id: 3, name: "Autre villa", clientName: "Jean Martin", code: "789" }];
    expect(evaluateFinancialPdf("DEVIS 123\nJean Martin\nHT 120", "", duplicate).status).toBe("financial_excluded");
    expect(evaluateFinancialPdf("DEVIS 123\nJean Martin\nCode projet : 789", "", duplicate).projectId).toBe(3);
    expect(evaluateFinancialPdf("DEVIS 123\nClient : Jean Martin\nProjet : Autre villa", "", duplicate).projectId).toBe(3);
  });

  it("ignores documents for inactive projects", () => {
    expect(evaluateFinancialPdf("DEVIS 123\nJean Martin", "", [{ ...projects[0], status: "closed" }]).status).toBe("archived_project_candidate");
    expect(evaluateFinancialPdf("FACTURE 123\nJean Martin", "", [{ ...projects[0], archivedAt: "2026-01-01" }]).status).toBe("archived_project_candidate");
  });

  it("classifies kinds independently of identity", () => {
    expect(classifyInboxKind("FACTURE D'AVOIR\nX").kind).toBeNull();
    expect(classifyInboxKind("Situation mensuelle\nFacture 12").kind).toBe("situation");
  });

  it("hides parked legacy items", () => {
    for (const status of ["financial_excluded", "financial_identity_review", "unmatched_sender", "low_relevance"]) {
      expect(emailVisibleByDefault({ extractionStatus: status })).toBe(false);
      expect(emailNeedsAttention({ extractionStatus: status })).toBe(false);
    }
  });
});

describe("PDF triage boundary", () => {
  it("does not reuse an old email-qualified admission", async () => {
    const buffer = Buffer.from("%PDF-1.7 legacy");
    const reader = vi.fn().mockResolvedValue({ text: "FACTURE 123\nTotal TTC 120", method: "text" });
    const previous = await triageFinancialPdf(buffer, "Jean Martin", projects, undefined, reader);
    const legacy = { ...previous, version: 3, decision: { ...previous.decision, status: "eligible" as const, projectId: 1, identitySource: "email" as const } };
    const next = await triageFinancialPdf(buffer, "Jean Martin", projects, legacy, reader);
    expect(next.decision).toMatchObject({ status: "financial_excluded", projectId: null });
    expect(reader).toHaveBeenCalledTimes(2);
  });
  it("rejects fake PDFs without calling recognition", async () => {
    const reader = vi.fn();
    const r = await triageFinancialPdf(Buffer.from("not PDF"), "", projects, undefined, reader);
    expect(r.decision.status).toBe("financial_excluded");
    expect(reader).not.toHaveBeenCalled();
  });
  it("reuses fingerprint-bound OCR and re-evaluates project state", async () => {
    const reader = vi.fn().mockResolvedValue({ text: "FACTURE 123\nJean Martin\nTTC 120", method: "ocr" });
    const buffer = Buffer.from("%PDF-1.7 scanned");
    const first = await triageFinancialPdf(buffer, "", projects, undefined, reader);
    const next = await triageFinancialPdf(buffer, "", [{ ...projects[0], archivedAt: "2026" }], first, reader);
    expect(next.decision.status).toBe("archived_project_candidate");
    expect(reader).toHaveBeenCalledTimes(1);
  });
  it("does not turn OCR failures into exclusions", async () => {
    await expect(triageFinancialPdf(Buffer.from("%PDF-1.7"), "", projects, undefined, async () => { throw new Error("OCR unavailable"); })).rejects.toThrow("OCR unavailable");
  });
  it("reads email text but not attachment bodies", () => {
    const body = (text: string) => ({ data: Buffer.from(text).toString("base64url") });
    expect(emailBodyText([{ mimeType: "text/plain", body: body("Jean Martin") }, { mimeType: "text/plain", filename: "other.txt", body: body("Alice Durand") }])).toBe("Jean Martin");
  });
});
