---
name: Situation line matching
description: Why situation PDF lines can silently count at 0 % and how the review exposes it.
---
A situation line counted at 0 % is usually a MATCHING miss, not an extraction miss: the AI reads the line correctly but tidies wording (e.g. fixes a devis typo), so exact/containment matching fails. Check situations.ai_extracted_data before blaming the scrape.

**Why:** FC261113 (Dec 2026) was first misdiagnosed as a page-break extraction failure; the stored extraction had the line at 100 %/285 €.

**How to apply:** matching is fuzzy + gap-aligned with money corroboration; the review recomputes matching on read against the stored extraction to show per-line PDF amounts, unmatched PDF lines and a printed-total mismatch alert. Keep these read-time checks advisory (never auto-change approved %).
