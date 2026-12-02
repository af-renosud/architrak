---
name: Sidebar tools
description: Archidoc parity and scope for the expandable lower-left utility area.
---
The user wants a lower-left tool area above Settings, starting only with a simple calculator matching Archidoc's calculator style. Future tool icons should use the same consistent sizing.

**Why:** The user supplied Archidoc references and explicitly intends to add more tool sets later; this is a shared-product visual convention, not a request to copy every pictured tool now.

**How to apply:** Preserve the calculator's reference styling and uniform tile grid when adding individually requested tools. Do not populate the area with unrequested placeholder tools.

**Sidebar grouping (Dec 2026):** nav is grouped Work / Money / Reference with one Inbox entry (Documents + Messages views). Settings belongs to Reference conceptually but stays pinned below the tool area so the calculator remains "above Settings". Old `/documents` and `/communications` addresses (incl. email deep links) must keep redirecting into the Inbox with their query string; operator `/admin/ops/*` pages are reached from Settings → Operations, not the sidebar.
