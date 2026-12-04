import { sql } from "drizzle-orm";
import { db } from "../db";
import type { DevisMoneyCoverage, MoneyCoverageLink } from "@shared/devis-money-coverage";

type LinkRow = {
  kind: "invoice" | "situation" | "deposit_certificat" | "deposit_deduction";
  item_id: number | null;
  certificat_id: number;
  certificate_ref: string | null;
  issued: boolean;
  applied_ttc: string | null;
};

const ISSUED = sql`(c.pdf_storage_key IS NOT NULL OR c.status IN ('ready', 'sent', 'paid'))`;

/**
 * Read-only: which live (non-superseded) certificates cover each invoice and
 * situation of one quotation, the deposit's own certificate, and the later
 * certificates that deducted the deposit. Late associations are documentary
 * and are reported as certified too, since the invoice is claimed by them.
 */
export async function getDevisMoneyCoverage(devisId: number): Promise<DevisMoneyCoverage> {
  const result = await db.execute<LinkRow>(sql`
    SELECT 'invoice' AS kind, s.invoice_id AS item_id, c.id AS certificat_id, c.certificate_ref,
      ${ISSUED} AS issued, NULL::text AS applied_ttc
    FROM certificat_sources s
    JOIN certificats c ON c.id = s.certificat_id
    JOIN invoices i ON i.id = s.invoice_id
    WHERE i.devis_id = ${devisId} AND c.status <> 'superseded'
    UNION ALL
    SELECT 'situation', s.situation_id, c.id, c.certificate_ref, ${ISSUED}, NULL::text
    FROM certificat_sources s
    JOIN certificats c ON c.id = s.certificat_id
    JOIN situations si ON si.id = s.situation_id
    WHERE si.devis_id = ${devisId} AND c.status <> 'superseded'
    UNION ALL
    SELECT 'deposit_certificat', NULL, c.id, c.certificate_ref, ${ISSUED}, NULL::text
    FROM certificats c
    WHERE c.acompte_devis_id = ${devisId} AND c.status <> 'superseded'
    UNION ALL
    SELECT 'deposit_deduction', a.invoice_id, c.id, c.certificate_ref, ${ISSUED}, a.applied_ttc::text
    FROM invoice_acompte_applications a
    JOIN certificats c ON c.id = a.certificat_id
    WHERE a.devis_id = ${devisId} AND c.status <> 'superseded'
    ORDER BY certificat_id
  `);
  const coverage: DevisMoneyCoverage = { invoices: [], situations: [], depositCertificats: [], depositDeductions: [] };
  for (const row of result.rows) {
    const link: MoneyCoverageLink = {
      certificatId: Number(row.certificat_id),
      certificateRef: row.certificate_ref,
      issued: Boolean(row.issued),
    };
    if (row.kind === "invoice" && row.item_id != null) coverage.invoices.push({ ...link, invoiceId: Number(row.item_id) });
    else if (row.kind === "situation" && row.item_id != null) coverage.situations.push({ ...link, situationId: Number(row.item_id) });
    else if (row.kind === "deposit_certificat") coverage.depositCertificats.push(link);
    else if (row.kind === "deposit_deduction" && row.item_id != null && row.applied_ttc != null) {
      coverage.depositDeductions.push({ ...link, invoiceId: Number(row.item_id), appliedTtc: row.applied_ttc });
    }
  }
  return coverage;
}
