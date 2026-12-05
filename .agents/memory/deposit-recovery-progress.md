---
name: Deposit recovery by progress
description: Default acompte recovery rule, recovery basis, and how deposit invoices certified as works are handled.
---
Rule: without a Marché rule, the deposit is recovered **in proportion to progress** (cumulative works ÷ contract total, as a 2-decimal % like contractors print, e.g. 43,10 %). Contract total = Marché total, else the contractor's signed Devis on the project. No total → asap.
The recovery basis is the deposit actually paid (a deposit certificate's net HT), not the nominal deposit, so retenue withheld on a legacy deposit certificate isn't taken twice.
A progress certificate whose only source is a devis's deposit invoice is auto-reclassified as that devis's deposit certificate (sets acompte_devis_id) before any derivation/deduction read.

**Why:** owner (Dec 2026) asked for recovery "as the contractor did" and insisted fixes be self-service, never needing the agent to patch data. A real C1 had certified the deposit invoice as works, which double-counted it.
**How to apply:** operators change the rule on the contractor's Marché; the certificate preview explains rule, basis and progress beside the "Récupération acompte" line.

## Linked deposit invoices must stay certifiable
Once a facture d'acompte is linked (acompteState 'invoiced'), the no-invoice deposit path and progress certificates both refuse it; the deposit certificate is created from the invoice's own figures (invoice = certificate source).
**Why:** both refusals pointed at each other and left operators with only the manual exception (real production dead end).
**How to apply:** any new refusal of deposit invoices must name a working route; never leave a deposit state with no certificate path.
