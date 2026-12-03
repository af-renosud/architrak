-- One-shot production clean-up for the simple document inbox (backstop).
--
-- Removes the 32 parked/duplicate intake cards the owner reviewed, by
-- explicit id. Data-only and idempotent: rows already gone are skipped.
-- Each row is re-checked under lock and kept when anything still depends on
-- it (filed record, restrict evidence, situation / marché provenance).
-- Fee-invoice provenance is SET NULL by design and the fee invoice keeps its
-- own copy of the storage key, so the PDF survives (object deletion is
-- deferred to the app, which re-checks every storage-key column first).
-- Linked source emails are tombstoned (skipped + intake deleted) so the
-- Gmail sweep never re-captures them.
DO $$
DECLARE
  r RECORD;
  email_key TEXT;
BEGIN
  FOR r IN
    SELECT d.* FROM project_intake_documents d
     WHERE d.id IN (36, 40, 42, 45, 46, 48, 49, 52, 64, 71, 74, 77, 90, 99, 101, 105, 110, 111,
                    113, 115, 116, 117, 118, 122, 135, 142, 143, 144, 145, 146, 151, 152)
       AND d.promoted_id IS NULL
       AND d.promoted_kind IS NULL
       AND d.routing_state IN ('parked', 'duplicate', 'unrouted', 'failed', 'pending')
       AND d.analysis_state <> 'analyzing'
     ORDER BY d.id
     FOR UPDATE
  LOOP
    IF EXISTS (SELECT 1 FROM devis WHERE source_intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM invoices WHERE source_intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM acompte_no_invoice_payments WHERE source_intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM invoice_acompte_applications WHERE source_intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM intake_project_identity_resolutions WHERE intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM intake_manual_promotions WHERE intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM situations WHERE source_intake_document_id = r.id)
       OR EXISTS (SELECT 1 FROM marche_documents WHERE source_intake_document_id = r.id)
    THEN
      RAISE NOTICE 'inbox cleanup: intake % kept (still referenced)', r.id;
      CONTINUE;
    END IF;

    email_key := NULL;
    IF r.source_email_document_id IS NOT NULL THEN
      UPDATE email_documents
         SET extraction_status = 'skipped',
             intake_deleted_at = COALESCE(intake_deleted_at, now()),
             updated_at = now()
       WHERE id = r.source_email_document_id
         AND devis_id IS NULL AND invoice_id IS NULL
       RETURNING storage_key INTO email_key;
    END IF;

    DELETE FROM project_intake_documents WHERE id = r.id;

    INSERT INTO app_settings (key, value)
    VALUES ('inbox_cleanup_object:' || r.storage_key, 'intake ' || r.id)
    ON CONFLICT (key) DO NOTHING;
    IF email_key IS NOT NULL AND email_key <> r.storage_key THEN
      INSERT INTO app_settings (key, value)
      VALUES ('inbox_cleanup_object:' || email_key, 'email for intake ' || r.id)
      ON CONFLICT (key) DO NOTHING;
    END IF;
  END LOOP;
END $$;
