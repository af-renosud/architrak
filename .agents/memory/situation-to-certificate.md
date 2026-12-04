---
name: Situation to certificate step
description: How a confirmed situation reaches a certificate, and the owner's rule on who decides whether a situation is an invoice.
---
A confirmed situation is certified through the invoice-first certificate flow: it must be linked to an invoice (situations.invoiceId), and the certificate then uses the situation's period figures.

The architect decides per situation (owner, 2026-12-04): some contractors' situation PDF IS the invoice (facture de situation, e.g. "FC…" numbers); others get the situation signed and invoice separately. Never infer it automatically.

**Why:** before this, nothing ever linked a situation to an invoice, so confirmed situations dead-ended and only the manual-exception certificate path remained.

**How to apply:** "Use as invoice" creates a pending invoice from the situation then approves it via the shared approval service (fee entries). Undo is allowed only while no live certificate uses it; it deletes only invoices carrying the situation marker note, reversing their unbilled fee entries. invoiceId is sealed from the generic situation PATCH.
