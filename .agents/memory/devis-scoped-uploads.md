---
name: Devis-scoped uploads
description: User decision that invoices and situations can be uploaded from inside a devis, with the chosen devis as the link
---
Invoices and situations can be uploaded directly inside the devis they belong to. The architect's choice of devis is the relationship, so no reference matching is needed. Intake remains the general inbox; it is not the only way to link documents.
**Why:** the user (2026-12-03) found intake's parking and "Attach / Submit anyway" confusing when a situation didn't print its quote number. It is clearer, and the architect's own responsibility, to pick the quote and upload there.
**How to apply:** never send in-devis upload buttons back to intake. Keep the server checks: a different company's SIREN is refused, a duplicate situation number with a PDF is refused, an existing open draft is refused. Uploading creates only a draft for review and never approves anything.
