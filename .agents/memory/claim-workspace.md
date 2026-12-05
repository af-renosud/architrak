---
name: Claim workspace
description: Durable decisions behind the per-claim check → certificate → send screen.
---
- Invoice/situation contractor questions reuse the Devis question storage, portal and thread (user requirement). Devis-only lists, counts and bundles must exclude claim-tagged questions.
- Questions go to the Devis contractor's portal; if a claim's invoice belongs to another contractor, refuse questions entirely (wrong-business disclosure), not just re-address the email.
- Asking again on a line never drops text: unsent draft is rewritten, sent/closed threads get a new architect message.
- A situation checked together with its invoice continues under the invoice's claim key; the client follows the returned invoice id.
- The deposit generator certifies the Devis's linked deposit invoice; an invoice-read deposit claim must be linked first (or refused if another is linked).
- Each claim record has one canonical identity; any alias (old key, linked document) must resolve to it, or the workspace strands.
- A deposit with no invoice has no document approval behind it: certification waits for an explicit architect check bound to the exact figures shown.
- A final certificate is chosen by the architect (never auto-detected) and created in one audited step with its release/PV-override choices; an override reason must be deliberately confirmed, never captured mid-typing.
- UI gates on corrected on-screen figures; the server re-validates authoritatively.
- Old payment paths are retired (architect sign-off): outside the workspace, screens show status + "Open claim" links only; the certificate detail dialog's Send is the single kept fallback, and must stay gated on undelivered + follow the live list.
- A no-invoice deposit check never carries over to a later-linked invoice: workspace requests with a checked version are refused if the deposit is now invoiced.
**How to apply:** when touching Devis questions, payment-claim keys, deposit certification or the certificat send gate.
