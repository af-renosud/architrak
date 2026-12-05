# Payment workflow audit: situations, invoices, certificates

Audited 5 December 2026. Report only: no application behaviour was changed.
Scope: everything that happens after a quotation is signed, up to the moment a
certificate is issued and paid. Quotation processing is out of scope; it works
well and is the reference for quality.

## 1. The job, stated once

A contractor asks to be paid. The architect must check the claim, certify the
right amount, and send the payment instruction to the client, **quickly and
precisely**. Everything in this part of the app should serve that sentence.

## 2. Verdict

The **financial engine is sound** and should be kept: server-computed figures,
the deductions calculation (retenue, prorata, deposit recovery, TVA, PV/MV),
the issuance seal, the record of which documents each certificate covers,
locking against double-certification, and the payment ledger.

The **workflow built on top of it is the problem**. It is organised around
document types (situation, invoice, deposit, certificate) rather than around
the one thing the architect is doing: *processing a payment claim*. Each
earlier rework added a new path beside the old ones without removing any, so
the number of routes, screens and states has grown with each attempt.

## 3. Findings

### F1. One payment = five records, each with its own life cycle

| Record | States the architect drives | Where |
|---|---|---|
| Situation | draft → confirmed, plus separate "source confirmed", plus per-line % review, plus "is the invoice" / "link invoice" | Quotation › Situations section |
| Invoice | draft → *confirm* → pending → *approve* → approved (and a separate paid date that blocks certification) | Payments › Factures |
| Deposit (on the quotation) | none → pending → invoiced → paid → applied | Quotation card + deposit buttons |
| Certificate | draft → *mark Ready* → ready → *send* (seal) → sent → paid; superseded via reissue | Certificats page **and** project Payments › Certificats |
| Payment | ledger entries, email-detected suggestions to confirm or dismiss | Certificate dialog, Inbox › Messages, Today |

About **17 states** and **4–5 separate "yes, this is right" clicks on
different screens** before one payment instruction leaves the office (for a
situation: confirm the lines → choose "is the invoice" → approve the invoice →
create the certificate → mark it Ready → send).

### F2. Too many doors into the same room

- **7 ways to create a certificate**: per-invoice button in Factures; multi-select
  in Factures; "New certificate" on the Certificats page; "New certificate" in
  the project's Payments tab; the certificate panel inside the quotation; the
  per-situation "Create certificate"; the deposit button on the quotation. Plus
  indirect creators: deposit confirmation from the Inbox, reissue, "link
  existing certificate", request resolution.
- **6 places to send**: Certificats page, project tab (two buttons),
  certificate dialog, quotation certificate panel, Today "awaiting dispatch".
- **Two separate certificate screens**: the global Certificats page and the
  project Payments › Certificats tab each have their own list and their own
  creation form.
- Backend: 20 certificate routes, 15 invoice routes, 15 situation routes, 4
  deposit routes. `server/routes/certificats.ts` alone is 2,662 lines.

### F3. The flow bounces between screens

"New certificate" opens a chooser whose main button ("Certify invoices") sends
the user to the Factures tab to start again. "Review invoices" goes to Factures.
The situation's "Create certificate" goes elsewhere again. Each jump loses
context: which contractor, which claim, why.

### F4. Special cases are separate pipelines, so they create dead ends

Deposit without invoice, deposit with invoice, deposit confirmed from the
Inbox, supplier direct payment, final certificate (solde) with retenue release
and PV gate, reissue, late invoice association, disputed-amount resolution,
and the manual exception each have their own endpoint and their own
eligibility rules. When one rule refers to another path ("use the invoice
path"), and that path refuses the case, the user is stuck. **FD00000151 was exactly
this**: the deposit route required "pending", the invoice route refused deposit
invoices, and the screens hid the invoice.

### F5. Hidden consequences

- Approving an invoice also creates the architect's fee entries (honoraires).
- Issuing a certificate silently moves the deposit state to "paid".
- An invoice with a paid date can no longer be certified.
- The deposit recovery on a later certificate depends on whether the deposit was
  certified via an invoice or without one.

None of these are wrong, but none of them are visible at the moment the user
acts.

### F6. No single "what do I have to do" list

Work waiting for the architect is spread across: Inbox (new documents),
Factures (invoices to confirm/approve), quotation cards (situations, deposit
reminders), Certificats (drafts, Ready), Today (awaiting dispatch, payment
suggestions). There is no one list of "claims waiting for a certificate".

## 4. Target architecture

### 4.1 One concept: the payment claim

Every request for money becomes **one claim** with one life cycle, whatever
the paper looks like:

| The contractor sent… | Claim type (auto-detected) |
|---|---|
| Facture d'acompte, or nothing (deposit due on the signed devis) | Deposit |
| Invoice, situation, or a situation that is its own invoice | Progress |
| Final invoice / décompte | Final (solde) |
| Supplier invoice | Supplier direct payment |

Situation, invoice and deposit records remain in the database as **evidence**;
the architect no longer manages them as separate objects.

### 4.2 One list

**"To certify"**: one list of every open claim, shown on Today (all projects) and
in the project's Payments tab (filtered). Each row: contractor, quotation, claim
type, amount, what is missing (if anything). This replaces the scattered
prompts in F6. Every other screen (quotation money section, Factures,
Situations) shows status and a link into the claim. They no longer have
their own buttons for this.

### 4.3 One workspace, three fixed steps

Clicking a claim opens the same workspace every time:

1. **Check the claim.** The PDF sits beside the extracted figures; for situations,
   the line-by-line % sits beside the quotation. One "Claim checked" action
   replaces situation confirm + "is the invoice" + invoice confirm + invoice
   approve. Fee entries are created here and this is shown on screen.
2. **Check the certificate.** A server-computed preview: works to date, PV/MV,
   retenue, prorata, deposit recovery, TVA, net to pay HT/TTC, banking check.
   Anything missing is listed **with its fix in place** (e.g. "Acompte not set
   up: set it up here"), never "go to another path".
3. **Issue and send.** Seal, PDF, email, optional architect invoice attachment, in one
   action. The separate "mark Ready" step disappears.

Afterwards: **issued = payable** (existing policy). Payment is tracked passively;
email-detected payments are confirmed with one click; chasing happens only by
exception.

### 4.4 States, reduced

- Claim: **To check → Checked → Certified**.
- Certificate: **Draft → Issued → Paid** (plus Superseded for reissue).

Down from ~17 to 6 visible states. Internal columns can stay for audit; the
user sees only these.

### 4.5 Exceptions live inside the workspace

Manual certificate (with reason), reissue, late invoice association, disputed
amount, final certificate with retenue release: these become actions **inside**
the claim or certificate workspace, under "Other actions", using the same
three steps. They no longer have their own doors.

### 4.6 What is kept, changed and retired

| Keep (engine) | Change (orchestration) | Retire (after migration) |
|---|---|---|
| Deductions calculation, TVA authority, seal, certificate sources, advisory locks, payment ledger, reissue chain, IBAN gate, PV gate | One claim service in front of the existing create/seal services; one claim list endpoint; one workspace UI | Per-invoice and multi-select creation in Factures; the separate creation dialog in the project Certificats tab; quotation certificate panel buttons; situation "create certificate"; separate deposit routes and buttons; the "Ready" step |

## 5. Risks and how to contain them

- **Money correctness**: the new layer calls the existing calculation and seal
  services; no figure is recomputed in a new place. The existing test suite stays the
  safety net, plus scenario tests per claim type (deposit with or without an
  invoice, situation, multi-invoice, final, supplier).
- **Existing records**: issued certificates are never touched. Open invoices,
  situations and deposits are mapped into claims by a read-only projection
  first; old screens are retired only after the new list shows the same work.
- **Half-done again**: the plan ends with an explicit removal phase and a
  check that no old entry point remains.

## 6. Decisions (answered by the architect, 5 December 2026)

1. Invoice "confirm" and "approve" merge into one **"Claim checked"**. Yes.
2. The separate **"Ready"** step is dropped; issuing and sending is one action. Yes.
3. Several checked claims from one contractor go on **one certificate by default**, with an option to split. Yes.
4. Situation line-by-line % review is **always shown**, with lines matching the quotation already ticked so only differences need attention. Yes.
5. The Certificats page becomes **history/archive only**; work happens in the "To certify" list. Yes.

### Binding constraints from the architect

- **The visual check of a facture or situation must work like the devis check**, which is effective: original PDF beside the
  figures (same viewer and layout as the quotation review), corrections in place,
  problems listed with a link to the exact line/field, no fabricated edits when
  the claim is already correct, and one explicit, visible approval of the saved
  version. The claim check reuses the quotation review components rather than
  building a new viewer.
- **Contractor questions must exist on factures and situations, as on the devis.**
  Today they do not: the devis lets the architect flag a line, write a
  question (or a general question), send it with "Envoyer à l'entreprise"
  (email + contractor portal), and follow the replies. That system is tied to
  quotation lines only; the invoice and situation screens have no way to
  message the contractor. The claim check will reuse the same question system,
  editor and portal.
- **Nothing useful is removed without the architect's sign-off.** Before any
  old screen, button, route or state is retired, a list of what would be
  removed, and what replaces each item, is presented for approval. Until then,
  old paths stay working alongside the new flow.

## 7. Suggested delivery phases (to plan after decisions)

1. Claim projection and the "To certify" list (read-only, beside today's screens).
2. The claim workspace (check → certificate → issue and send) for progress and
   deposit claims.
3. Final, supplier and exception actions inside the workspace.
4. Present the retirement list for sign-off; remove only the approved items; final consistency check.

## 8. Retirement list (for sign-off)

Prepared 5 December 2026, after the claim workspace was delivered. Nothing on
this list has been removed. Each item is removed only once the architect
approves it; items that are kept stay working as today. In every case the
records themselves (certificates, invoices, situations, deposits, audit
history, issued PDFs) are untouched, and old links (email links with
`?tab=`, `certificatId=`, `invoice=`) keep opening a sensible page.

| # | Item | Where today | Replaced by | Behaviour lost | Recommendation |
|---|---|---|---|---|---|
| R1 | "Create certificat" / "Supplier direct payment" per invoice | Payments › Factures, each invoice row | Workspace step 2 (same server calculation, supplier track included) | None | Remove; the row shows status + "Open claim" |
| R2 | Multi-select "Create certificat" | Payments › Factures toolbar | Workspace groups a contractor's checked claims on one certificate by default; untick to split | None | Remove |
| R3 | Invoice "Confirm" and "Approve" buttons | Payments › Factures, invoice review | One "Claim checked" (same services; fee entry shown on screen) | None | Remove; invoices are reviewed in the claim |
| R4 | Situation "Confirm", "Is the invoice", "Link invoice", "Create certificate" | Quotation › After signing › Situations | Workspace step 1 (line % review, invoice choice) and step 2 | None. "Unlink invoice" is not in the workspace | Remove these four; keep "Unlink invoice" |
| R5 | "Create certificat" in the quotation certificate panel | Quotation › After signing | Status + "Open claim" link | None | Remove the button; keep the panel as a status view |
| R6 | Deposit "Generate deposit certificate" button | Quotation card (Devis tab) | Deposit claim in "To certify" (now bound to the checked amount) | None | Remove; show deposit status + "Open claim" |
| R7 | "New certificate" chooser + invoice route | Certificats page and project Payments › Certificats | "To certify" list | None for invoice-based certificates | Remove the chooser's invoice path; the Certificats page becomes history (decision 5) |
| R8 | Manual certificate form (no invoice, with reason) | Certificats page and project tab (two copies) | Not in the workspace yet | Manual exception certificates | **Keep one copy** (Certificats page); remove the duplicate form in the project tab |
| R9 | "Mark Ready" step | Certificate status menu, send requirement text | Issue and send directly from draft (server already allows it) | None; existing "Ready" certificates display as Draft and can still be sent | Remove |
| R10 | Send buttons outside the workspace | Certificats list, project tab (two), quotation panel | Workspace step 3 | None | Remove; rows link to the claim or certificate |
| R11 | Send in the certificate detail dialog | Certificate dialog | Workspace step 3 for claims | Sending manual / pre-workspace drafts, which have no claim | **Keep** as the single fallback |
| R12 | Today "Certificates awaiting dispatch" send button | Today | Row links into the workspace / certificate | None | Replace the button with an "Open" link; keep the list |
| R13 | Server route `POST /api/invoices/:id/create-certificat` | API | `from-invoices` (used by the workspace) | None once R1 is removed | Remove after R1 |

Kept regardless (not on the list): reissue, late invoice association, payment
recording and email-detected payment confirmation, Inbox deposit "paid"
confirmation (records a payment, creates no certificate), request
resolution, and every calculation, seal, lock and ledger service.

### 8.1 Removal carried out (5 December 2026)

The architect approved R1–R10, R12 and R13 and kept R11. All approved items
are now removed:

| # | What the screen shows now |
|---|---|
| R1–R3 | Each invoice row in Payments › Factures shows its status and an "Open claim" link (`/claims/invoice:<id>`); drafts and pending invoices link to the claim's check step. No create, multi-select, confirm or approve buttons. Discard, request resolution, Reopen and payment recording stay. |
| R4 | Situations show status and links into the claim (`/claims/situation:<id>`). Upload invoice and "Unlink invoice" stay. |
| R5 | The quotation certificate panel is a status view with claim links. |
| R6 | The deposit on the quotation card links to its deposit claim (`/claims/deposit:<devisId>`). Mark paid stays. |
| R7 | The certificate chooser offers only the manual exception; invoice-based certificates start from "To certify". |
| R8 | The manual form exists once, on the Certificats page. The project Certificats tab lists certificates and links to "To certify" and the Certificats page. |
| R9 | No "Mark Ready" step. Older "Ready" certificates display as Draft and can still be sent. |
| R10 | Certificate lists, the project tab, the Communications tab and the quotation panel no longer send; they link to the certificate. |
| R11 (kept) | Send in the certificate detail dialog is the single fallback for certificates without a claim. |
| R12 | Today's "awaiting dispatch" list keeps its rows, each with an "Open" link. |
| R13 | `POST /api/invoices/:id/create-certificat` is gone; the workspace uses `from-invoices`. |

Old links (`?tab=`, `certificatId=`, `invoice=`) still open the same pages.
A test (`client/src/components/claims/__tests__/claim-workspace-no-bypass.test.ts`)
fails if any screen outside the workspace calls a create, approve or send
endpoint again.
