---
name: To-certify claims projection
description: The read-only "To certify" list mirrors certificate eligibility rules that live elsewhere; keep them in lockstep.
---
The "To certify" list (payment claims) re-states eligibility from the certificate-from-invoices derivation, the client certificate creation router (deposit options) and the situation-as-invoice service. It never computes money itself beyond the same period-claim formula.

**Why:** the user's rebuild plan is phased; the list must show every certifiable item exactly once and never a certified one, while old screens still do the work.

**How to apply:** when changing any certificate refusal rule, deposit option or situation invoice rule, update the projection and its parity tests in the same change. "Final" is not detectable from invoice data (solde is chosen on the certificate), so claims default to progress.
