---
name: Clickable links in notes
description: Convention that every read-only notes/message display renders web addresses as clickable links.
---
Every read-only display of free text that people type (notes, running notes, line check notes, conversation messages, resolution notes) must render through the shared LinkifiedText component so pasted URLs (e.g. Gmail deep links) open in a new tab.

**Why:** user asked (Dec 2026) that "any notes fields in the application" have clickable hyperlinks.

**How to apply:** when adding a new place that shows a note/message body, wrap the text in LinkifiedText. Editable textareas (e.g. the Jobs jotter) can't show links; links only appear in read-only views.
