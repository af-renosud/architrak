---
name: Claim workspace
description: Durable decisions behind the per-claim check → certificate → send screen.
---
- Invoice/situation contractor questions reuse the Devis question storage, portal and thread (user requirement). Devis-only lists, counts and bundles must exclude claim-tagged questions.
- Questions go to the Devis contractor's portal; if a claim's invoice belongs to another contractor, refuse questions entirely (wrong-business disclosure), not just re-address the email.
- Asking again on a line never drops text: unsent draft is rewritten, sent/closed threads get a new architect message.
- A situation checked together with its invoice continues under the invoice's claim key; the client follows the returned invoice id.
- The deposit generator certifies the Devis's linked deposit invoice; an invoice-read deposit claim must be linked first (or refused if another is linked).
- UI gates on corrected on-screen figures; the server re-validates authoritatively.
**How to apply:** when touching Devis questions, payment-claim keys, deposit certification or the certificat send gate.
