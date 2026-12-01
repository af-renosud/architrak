---
name: Guided certificate creation
description: Why certificate creation is invoice-first with a reasoned manual exception, and the accounting traps in chaining period entries.
---

Certificate creation is routed: pending deposit → approved contractor invoices → only then a manual
"exception" that needs a stored written reason. Manual entry is this period's works; the server
derives the cumulative from the latest prior progress certificate.

**Why:** the user's domain model — architects should normally never type figures; the first payment is
a deposit without invoice and later ones come from contractor invoices. Typing cumulative totals
confused operators.

**How to apply:**
- Any new creation entry point reuses the shared router; never reintroduce invoice-sum prefills.
- "Already certified" carried into the next certificate must add back the prior's period deposit
  recovery (and remove any holdback released). Prior net payable alone pays the deposit back, because
  the waterfall subtracts only the current period's recovery. This applied to the invoice path too.
- The prior chain is ordered by issue date with undated rows first, so period entries must refuse
  undated priors, a missing date, or backdating rather than silently skip intervening work.

**Deposit terms must reach the devis columns on every creation path.** The router, deposit gate and next-action rules read only `devis.acompte*`, never the AI extraction. The manual intake override once skipped them, so the deposit step silently disappeared (4 prod quotations repaired via a guarded data migration on 2026-12-01).
**How to apply:** any new devis insert path must spread the shared deposit insert-fields builder; a PDF deposit with no quotation deposit is surfaced as a warning, never auto-applied on read.
