-- Data-only repair: four production quotations whose PDF announces a deposit
-- (the AI extraction recorded acompteRequired=true with a percentage) but
-- whose deposit columns were never set. Three came through the manual intake
-- override, which did not copy deposit terms; one predates deposit handling.
-- Without the columns, the deposit gate and the guided certificate's deposit
-- step never appear.
--
-- Mirrors buildAcompteInsertFields: state 'pending', percent from the PDF,
-- HT amount taken verbatim when extracted, otherwise percent x devis HT.
-- Tightly guarded (exact id + code + number + project, still unset, state
-- 'none', extraction says required with a valid percent), so it is a no-op in
-- dev, on replay, and once an architect has set the terms by hand. Numeric
-- casts are wrapped in CASE so no other row's JSON can make the boot fail.
WITH candidates AS (
  SELECT d.id,
         CASE WHEN (d.ai_extracted_data->>'acomptePercent') ~ '^[0-9]{1,3}(\.[0-9]+)?$'
              THEN round((d.ai_extracted_data->>'acomptePercent')::numeric, 2) END AS pct,
         CASE WHEN (d.ai_extracted_data->>'acompteAmountHt') ~ '^[0-9]{1,10}(\.[0-9]+)?$'
              THEN round((d.ai_extracted_data->>'acompteAmountHt')::numeric, 2) END AS amount,
         NULLIF(left(btrim(d.ai_extracted_data->>'acompteTrigger'), 500), '') AS trigger_text,
         d.amount_ht
  FROM devis d
  WHERE (d.id, d.project_id, d.devis_code, d.devis_number) IN (
      (23, 7, 'VRD.2.SERVICES NETWORKS & CONNECTIONS', 'DVT0000959'),
      (31, 8, 'AVE00000052', 'AVE00000052'),
      (40, 11, 'CL.1.DUCTED CLIM', '021997'),
      (41, 11, 'PB.2.RESEAUX DIVERS', '22004')
    )
    AND d.acompte_required = false
    AND d.acompte_state = 'none'
    AND d.acompte_invoice_id IS NULL
    AND d.status <> 'void'
    AND d.ai_extracted_data->>'acompteRequired' = 'true'
)
UPDATE devis d
SET acompte_required = true,
    acompte_percent = c.pct,
    acompte_amount_ht = CASE WHEN c.amount > 0 THEN c.amount ELSE round(c.amount_ht * c.pct / 100, 2) END,
    acompte_trigger = c.trigger_text,
    acompte_state = 'pending',
    updated_at = now()
FROM candidates c
WHERE d.id = c.id
  AND c.pct > 0
  AND c.pct <= 100;
