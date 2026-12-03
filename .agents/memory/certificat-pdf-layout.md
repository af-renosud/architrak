---
name: Certificat PDF layout
description: Rules for the approved three-page contractor certificat PDF (payment page, Appendix A contractor record, Appendix B project).
---
Page 1 shows only this certificat's scope; appendices carry context and are explicitly "not a payment request".

**Why:** the user approved a payment-first design after clients were confused by whole-contractor lists, unsigned Devis inside totals and a wrong (today's) certificat date.

**How to apply:**
- Acompte certificats are scoped to their own Devis with no invoices — never the whole contractor (that also made seal claim unrelated invoices as sources).
- Appendix A splits signed vs unsigned via the commitment authority; unsigned only in the dashed "pending" box.
- Retention: state "rate recorded on the marché" only when a marché exists; no marché ⇒ no agreed rate claimed. Show this-certificat holdback (cumulative − latest prior progress cert) separately from cumulative.
- Acompte percentage is printed only when % × devis HT reproduces net HT to the cent.
- Prince named pages (`page: appendixA`) do not inherit `@page` border/margins — declare them on each named page. Footer label per page comes from these named pages.
- IBAN/BIC stay red (#B23A48) — tested requirement, overrides the mockup's navy.
- For acompte certificats the IBAN-mismatch gate checks only the acompte's own Devis (user-accepted consequence of the scoping).
- Never claim retention as "agreed"; warnings stay: certificates = authorisations not payments, invoices ≠ certificates, pending Devis ≠ liabilities, historical works never change the amount payable.
- Page 1 of a progress certificat is tight: many Devis in scope may spill onto a second page — check real multi-Devis renders after layout edits.
- Shared helpers used by the project-overview PDF (excluded commitments / external works HTML) are left untouched; certificat renders its own.

## Deposit (acompte) recovery note
Progress certificats that recover an opening deposit carry a client note explaining progressive recovery, with figures: paid, recovered earlier, this certificat, and still to recover. The note sits after the payment section and must not split across pages. It is shown only when the figures reconcile with the deposit paid; otherwise the explanation appears without figures.
**Why:** clients read the "Remboursement d'Acompte" line as the whole deposit and raise queries. The user approved the wording.
**How to apply:** the payment page is already full, so new client notes must go after the payment section, never inside it. DocRaptor test-mode watermarks hide the top lines of each page, so check page text with pdftotext.
