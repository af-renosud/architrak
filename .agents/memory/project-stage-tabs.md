---
name: Project page stage tabs
description: How the project page's five stage tabs map old ?tab= values; rules for adding views or links.
---
The project page shows five stage tabs (Overview, Inbox, Quotations, Payments, Fees). Each hosts the original screens as sub-views whose ids are the historical `?tab=` values. The address is the only source of truth for the active view.

**Why:** links already sent in emails and server-generated hrefs use `tab=devis|factures|intake|…` plus `devis=`/`invoice=`, so they must never break. The user wanted a layout regrouping, not a rewrite.

**How to apply:** add new project screens as a sub-view in the shared mapping module, not as a new top-level tab. In-app jumps call the page's tab setter with a sub-view id. Old-form hrefs remain valid, so there's no need to rewrite them. The Inbox tab badge counts only items needing action (review + unfiled attachments + draft/queued/failed comms), not the full message history.
