import type { Express } from "express";
import { createServer, type Server } from "http";
import { rateLimit } from "../middleware/rate-limit";

import projectsRouter from "./projects";
import architectFeeInvoicesRouter from "./architect-fee-invoices";
import contractorsRouter from "./contractors";
import marchesRouter from "./marches";
import lotsRouter from "./lots";
import lotCatalogRouter from "./lot-catalog";
import wishListRouter from "./wishlist";
import devisRouter from "./devis";
import quotationNextActionsRouter from "./quotation-next-actions";
import supportingPdfsRouter from "./supporting-pdfs";
import acompteRouter from "./acompte";
import devisChecksRouter from "./devis-checks";
import clientChecksRouter from "./client-checks";
import clientProjectShareRouter from "./client-project-share";
import clientReleasesRouter from "./client-releases";
import quotationWorksheetsRouter from "./quotation-worksheets";
import quotationChecksRouter from "./quotation-checks";
import clientBudgetRouter from "./client-budget";
import insuranceGateRouter from "./insurance-gate";
import invoicesRouter from "./invoices";
import situationsRouter from "./situations";
import marcheDocumentsRouter from "./marche-documents";
import certificatsRouter from "./certificats";
import certificatArchitectInvoiceRouter from "./certificat-architect-invoice";
import certificatPaymentsRouter from "./certificat-payments";
import certificatPaymentSuggestionsRouter from "./certificat-payment-suggestions";
import milestonePaymentSuggestionsRouter from "./milestone-payment-suggestions";
import feesRouter from "./fees";
import financialRouter from "./financial";
import externalWorksRouter from "./external-works";
import dashboardRouter from "./dashboard";
import archidocRouter from "./archidoc";
import gmailRouter from "./gmail";
import documentsRouter from "./documents";
import intakeRouter from "./intake";
import communicationsRouter from "./communications";
import settingsRouter from "./settings";
import webhooksRouter from "./webhooks";
import archisignWebhooksRouter from "./archisign-webhooks";
import archisignEnvelopesRouter from "./archisign-envelopes";
import archisignPublicRouter from "./archisign-public";
import exportRouter from "./export";
import benchmarksRouter from "./benchmarks";
import adminDevisRematchRouter from "./admin-devis-rematch";
import adminInvoiceRematchRouter from "./admin-invoice-rematch";
import adminPageHintBackfillRouter from "./admin-page-hint-backfill";
import adminExtractionAuditRouter from "./admin-extraction-audit";
import quotationExtractionReviewRouter from "./quotation-extraction-review";
import adminTransientFailuresRouter from "./admin-transient-failures";
import adminWebhookDlqRouter from "./admin-webhook-dlq";
import adminMirrorRestoreRouter from "./admin-mirror-restore";
import adminDriveUploadsRouter from "./admin-drive-uploads";
import adminPennylaneRouter from "./admin-pennylane";
import adminSignedPdfRecoveryRouter from "./admin-signed-pdf-recovery";
import devisManualSignoffRouter from "./devis-manual-signoff";
import devisClosureRouter from "./devis-closure";
import adminArchisignRenderingRouter from "./admin-archisign-rendering";
import healthzRouter from "./healthz";
import designContractsRouter from "./design-contracts";
import reconciliationRouter from "./reconciliation";
import signedDevisContractorCopiesRouter from "./signed-devis-contractor-copies";
import jobsJotterRouter from "./jobs-jotter";
import documentNotesRouter from "./document-notes";
import paymentClaimsRouter from "./payment-claims";
import claimsRouter from "./claims";

// IDOR / Tenancy assumption (single-tenant deployment):
// ArchiTrak runs as a dedicated single-firm deployment for Renosud
// (`@renosud.com` Google Workspace domain). All `@renosud.com` users
// authenticated via session cookies are treated as authorised operators
// for every resource in this database. There is intentionally NO
// row-level tenant ID, NO per-user ownership scoping on Project/Devis/
// Invoice/Certificat/Fee/Contractor/etc., and resource mutations
// (PATCH/DELETE) are NOT scoped to req.session.userId.
//
// If this app is ever multi-tenanted, every storage call below MUST be
// scoped by tenantId AND every mutation route MUST re-check that the
// target row belongs to the caller's tenant before write — the current
// `validateRequest` perimeter only checks shape, not ownership. Do NOT
// expose this server publicly without first adding row-level tenancy
// and ownership checks.

// Rate limiters: webhook is unauthenticated and takes external traffic, uploads
// hit AI extraction which is expensive, and the general API limiter is a
// belt-and-braces guard against runaway clients.
import documentChainRouter from "./document-chain";
import architectQuotationCorrectionRouter from "./architect-quotation-correction";
import planningEnvelopeRouter from "./planning-envelope";
const webhookLimiter = rateLimit({ name: "webhook", windowMs: 60_000, max: 60, message: "Webhook rate limit exceeded" });
const uploadLimiter = rateLimit({ name: "upload", windowMs: 60_000, max: 20, message: "Upload rate limit exceeded" });
const apiLimiter = rateLimit({ name: "api", windowMs: 60_000, max: 600, message: "API rate limit exceeded" });

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  // Health endpoints are mounted BEFORE `/api/*` rate limiting & auth so
  // platform probes and the post-deploy smoke gate (Task #125) reach
  // them unauthenticated. The deep probe has its own per-caller
  // limiter inside the router.
  app.use(healthzRouter);

  app.use("/api/webhooks", webhookLimiter);
  app.use(["/api/devis/:devisId/invoices/upload", "/api/devis/:devisId/situations/upload", "/api/projects/:projectId/devis/upload", "/api/projects/:projectId/intake/upload", "/api/design-contracts/preview", "/api/devis/:id/record-signed-copy", "/api/projects/:projectId/planning-envelope/import"], uploadLimiter);
  app.use(["/api/certificats/:id/payments","/api/certificat-payments/:id/evidence"],uploadLimiter);
  app.use("/api", apiLimiter);

  app.use(projectsRouter);
  app.use(contractorsRouter);
  app.use(marchesRouter);
  app.use(lotsRouter);
  app.use(lotCatalogRouter);
  app.use(wishListRouter);
  app.use(devisRouter);
  app.use(quotationNextActionsRouter);
  app.use(architectQuotationCorrectionRouter);
  app.use(supportingPdfsRouter);
  app.use(devisManualSignoffRouter);
  app.use(devisClosureRouter);
  app.use(acompteRouter);
  app.use(devisChecksRouter);
  app.use(clientChecksRouter);
  app.use(clientProjectShareRouter);
  app.use(clientReleasesRouter);
  app.use(quotationWorksheetsRouter);
  app.use(quotationChecksRouter);
  app.use(clientBudgetRouter);
  app.use(insuranceGateRouter);
  app.use(invoicesRouter);
  app.use(situationsRouter);
  app.use(marcheDocumentsRouter);
  app.use(certificatsRouter);
  app.use(paymentClaimsRouter);
  app.use(claimsRouter);
  app.use(certificatArchitectInvoiceRouter);
  app.use(certificatPaymentsRouter);
  app.use(certificatPaymentSuggestionsRouter);
  app.use(documentChainRouter);
  app.use(feesRouter);
  app.use(architectFeeInvoicesRouter);
  app.use(milestonePaymentSuggestionsRouter);
  app.use(financialRouter);
  app.use(externalWorksRouter);
  app.use(dashboardRouter);
  app.use(archidocRouter);
  app.use(gmailRouter);
  app.use(documentsRouter);
  app.use(intakeRouter);
  app.use(communicationsRouter);
  app.use(settingsRouter);
  app.use(webhooksRouter);
  app.use(archisignWebhooksRouter);
  app.use(archisignPublicRouter);
  app.use(archisignEnvelopesRouter);
  app.use(exportRouter);
  app.use(benchmarksRouter);
  app.use(adminDevisRematchRouter);
  app.use(adminInvoiceRematchRouter);
  app.use(adminPageHintBackfillRouter);
  app.use(adminExtractionAuditRouter);
  app.use(quotationExtractionReviewRouter);
  app.use(adminTransientFailuresRouter);
  app.use(adminWebhookDlqRouter);
  app.use(adminMirrorRestoreRouter);
  app.use(adminDriveUploadsRouter);
  app.use(adminPennylaneRouter);
  app.use(adminSignedPdfRecoveryRouter);
  app.use(adminArchisignRenderingRouter);
  app.use(designContractsRouter);
  app.use(reconciliationRouter);
  app.use(planningEnvelopeRouter);
  app.use(signedDevisContractorCopiesRouter);
  app.use(jobsJotterRouter);
  app.use(documentNotesRouter);

  return httpServer;
}
