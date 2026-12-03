---
name: Devis-scoped uploads
description: User decision that invoices and situations can be uploaded from inside a devis, with the chosen devis as the link
---
Invoices and situations can be uploaded directly inside the devis they belong to. The architect's choice of devis is the relationship, so no reference matching is needed. Intake remains the general inbox; it is not the only way to link documents.
**Why:** the user (2026-12-03) found intake's parking and "Attach / Submit anyway" confusing when a situation didn't print its quote number. It is clearer, and the architect's own responsibility, to pick the quote and upload there.
**How to apply:** never send in-devis upload buttons back to intake. Keep the server checks: a different company's SIREN is refused, a duplicate situation number with a PDF is refused, an existing open draft is refused. Uploading creates only a draft for review and never approves anything.

**Inbox role (owner decision, 2026-12-03):** the Gmail intake is a secondary backstop, not the main route. Keep it brutally simple:
- Admit only Devis, Facture, Situation and Honoraires (fee invoices and fee payment confirmations, inbound and outbound).
- Anchor every admitted document on the client name or project name, which the owner calls an "absolute identifier".
- Type priority: Situation, then Facture, then Devis.
- Ignore everything else silently.
- No automatic devis linking and no recovery workflows. The architect files each document under a quotation, and the AI reads it only at filing time.
- The parked and duplicate intake history was approved for deletion. Keep any shared PDF files that other records still use.

**Inbox filing contracts (learned in review, 2026-12-03):**
- Creating a quotation from the inbox must enqueue reconciliation, exactly like the in-project upload, or the quotation stays provisional.
- Honoraires cards are handed to the existing detected-fee-invoice review queue (captured with the intake id); confirmation still happens there.
- processInvoiceUpload reports a persisted invoice needing review as 409 with top-level `invoiceId` (durable, so file the card). A 503 means a retryable continuation, so the card stays open.
- Admission is two writes (email row, then card). A retry must repair a missing card rather than skip it. Filing claims older than the lease are treated as free.

**Automatic routing deleted (2026-12-03):** the old intake queue/router, manual promotion, relationship/duplicate recovery, the email-document auto-processor and the admin "Intake routing" page were removed from the code. Do not reintroduce background analysis or routing of inbox documents; the intake_jobs table remains only for historical rows.
