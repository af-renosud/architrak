/**
 * Schema-presence boot invariant (Task #136).
 *
 * Complements `assertJournalMatchesTracker` (#123) by walking the
 * journal and verifying, for every migration, that the live schema
 * agrees with what the tracker says was applied:
 *
 *   - tracker row present  → representative schema artifact MUST exist
 *   - tracker row absent   → representative schema artifact MUST NOT exist
 *
 * This catches the "tracker behind / schema fully forward" drift that
 * broke production this week (the inverse of the 2026-04-23 partial
 * apply): the count check passes only AFTER drizzle's migrate() has
 * already crashed re-running 0019/0020. This check runs first, against
 * the live DB at startup, and fails loudly with the offending tag and
 * artifact name BEFORE any migration is attempted.
 *
 * It also catches the rarer inverse direction — tracker says applied
 * but someone manually `DROP COLUMN`-ed the artifact — by failing the
 * "tracker present → artifact present" leg.
 *
 * Pure-data migrations (no schema artifact) are listed but skipped
 * for the artifact probe; they still benefit from the count invariant
 * in #123. Drop-only migrations are likewise data-only here because
 * "absence of column X" is fragile to subsequent re-introductions.
 *
 * The check list is intentionally data-driven: adding a new migration
 * means appending one entry to MIGRATION_ARTIFACTS. The migration-
 * replay test (#124) calls this same assertion against the throwaway
 * replay DB so CI catches drift before deploy.
 */
import fs from "node:fs";
import path from "node:path";
import type pg from "pg";
import { resolveMigrationsFolder } from "../migrate";

export type ArtifactKind =
  | { kind: "table"; table: string }
  | { kind: "column"; table: string; column: string }
  | { kind: "constraint"; table: string; constraint: string }
  | { kind: "index"; index: string }
  | { kind: "trigger"; table: string; trigger: string }
  | { kind: "all"; artifacts: ArtifactKind[] }
  | { kind: "data_only"; reason: string; rerunnable?: boolean };

export interface MigrationArtifact {
  tag: string;
  artifact: ArtifactKind;
}

/**
 * One entry per migration. The artifact must be something the
 * migration creates (table / column) — drop-only and data-only
 * migrations are tagged `data_only` because schema-state checks for
 * "absence of X" are fragile to later reintroductions.
 *
 * Adding a new migration MUST add a row here; the assertion throws if
 * the tracker has a hash that the journal lists but this table does
 * not cover.
 *
 * `rerunnable: true` on a data_only entry is an audited promise that the
 * migration's SQL is idempotent and SAFE to execute again even if it
 * already ran: either pure guarded DML (UPDATE/INSERT), or fully guarded
 * DDL (e.g. DROP CONSTRAINT IF EXISTS + re-ADD). Unguarded DDL (a bare
 * ADD CONSTRAINT / CREATE INDEX without IF EXISTS handling) must NOT
 * carry the flag — re-execution would FATAL the recovery. Only rerunnable data-only migrations are
 * executed by the tracker self-heal (Task #561); a data_only entry
 * WITHOUT the flag is stamped-only during self-heal, so if its effect
 * matters in production it must be re-shipped as a new rerunnable
 * migration. Set the flag on every new data-only DML backfill.
 */
export const MIGRATION_ARTIFACTS: readonly MigrationArtifact[] = [
  { tag: "0164_claim_questions_and_checks", artifact: { kind: "all", artifacts: [
    { kind: "column", table: "devis_checks", column: "invoice_id" },
    { kind: "column", table: "devis_checks", column: "situation_id" },
    { kind: "constraint", table: "devis_checks", constraint: "devis_checks_invoice_id_invoices_id_fk" },
    { kind: "constraint", table: "devis_checks", constraint: "devis_checks_situation_id_situations_id_fk" },
    { kind: "constraint", table: "devis_checks", constraint: "devis_checks_claim_subject_check" },
    { kind: "index", index: "devis_checks_situation_line_unique_idx" },
    { kind: "table", table: "claim_check_events" },
    { kind: "constraint", table: "claim_check_events", constraint: "claim_check_events_devis_id_devis_id_fk" },
  ] } },
  { tag: "0163_inbox_cleanup", artifact: { kind: "data_only", reason: "one-shot removal of 32 owner-reviewed parked/duplicate inbox cards by explicit id, guarded per row; no schema change", rerunnable: true } },
  { tag: "0162_document_notes", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "document_notes" },
    { kind: "constraint", table: "document_notes", constraint: "document_notes_one_subject" },
    { kind: "constraint", table: "document_notes", constraint: "document_notes_body_length" },
    { kind: "constraint", table: "document_notes", constraint: "document_notes_devis_id_devis_id_fk" },
    { kind: "constraint", table: "document_notes", constraint: "document_notes_invoice_id_invoices_id_fk" },
    { kind: "constraint", table: "document_notes", constraint: "document_notes_author_user_id_users_id_fk" },
  ] } },
  { tag: "0161_backfill_extracted_deposit_terms", artifact: { kind: "data_only", reason: "one-shot repair setting deposit terms read from the quotation PDF on four guarded production quotations — no schema change", rerunnable: true } },
  { tag: "0160_certificat_manual_exception_reason", artifact: { kind: "all", artifacts: [
    { kind: "column", table: "certificats", column: "manual_exception_reason" },
    { kind: "column", table: "certificats", column: "manual_exception_by_user_id" },
    { kind: "column", table: "certificats", column: "manual_exception_at" },
    { kind: "constraint", table: "certificats", constraint: "certificats_manual_exception_by_user_id_users_id_fk" },
  ] } },
  { tag: "0159_worksheet_client_share", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "client_worksheet_releases" },
    { kind: "table", table: "client_worksheet_comments" },
    { kind: "table", table: "worksheet_revision_requests" },
    { kind: "constraint", table: "client_worksheet_releases", constraint: "client_worksheet_releases_worksheet_id_quotation_worksheets_id_fk" },
    { kind: "constraint", table: "client_worksheet_comments", constraint: "client_worksheet_comments_release_id_client_worksheet_releases_id_fk" },
    { kind: "constraint", table: "client_worksheet_comments", constraint: "client_worksheet_comments_body_check" },
    { kind: "constraint", table: "worksheet_revision_requests", constraint: "worksheet_revision_requests_communication_id_project_communications_id_fk" },
    { kind: "constraint", table: "quotation_worksheet_audit", constraint: "quotation_worksheet_audit_action_check" },
    { kind: "index", index: "worksheet_revision_requests_request_id_idx" },
    { kind: "index", index: "client_worksheet_releases_worksheet_idx" },
    { kind: "trigger", table: "client_worksheet_releases", trigger: "client_worksheet_releases_sealed" },
  ] } },
  { tag: "0158_quotation_check_points", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_check_reviews" },
    { kind: "table", table: "quotation_check_ai_runs" },
    { kind: "constraint", table: "quotation_check_reviews", constraint: "quotation_check_reviews_action_check" },
    { kind: "constraint", table: "quotation_check_ai_runs", constraint: "quotation_check_ai_runs_devis_id_devis_id_fk" },
    { kind: "index", index: "quotation_check_reviews_devis_idx" },
    { kind: "index", index: "quotation_check_ai_runs_devis_idx" },
    { kind: "trigger", table: "quotation_check_reviews", trigger: "quotation_check_reviews_immutable" },
  ] } },
  { tag: "0157_quotation_client_worksheets", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_worksheets" },
    { kind: "table", table: "quotation_worksheet_lines" },
    { kind: "table", table: "quotation_worksheet_audit" },
    { kind: "constraint", table: "quotation_worksheets", constraint: "quotation_worksheets_devis_id_devis_id_fk" },
    { kind: "constraint", table: "quotation_worksheet_lines", constraint: "quotation_worksheet_lines_worksheet_id_quotation_worksheets_id_fk" },
    { kind: "constraint", table: "quotation_worksheet_lines", constraint: "quotation_worksheet_lines_tag_check" },
    { kind: "index", index: "quotation_worksheet_audit_worksheet_idx" },
    { kind: "trigger", table: "quotation_worksheet_audit", trigger: "quotation_worksheet_audit_immutable" },
  ] } },
  { tag: "0156_client_quotation_releases", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "client_quotation_releases" },
    { kind: "constraint", table: "client_quotation_releases", constraint: "client_quotation_releases_pkey" },
    { kind: "constraint", table: "client_quotation_releases", constraint: "client_quotation_releases_reason_check" },
    { kind: "constraint", table: "client_quotation_releases", constraint: "client_quotation_releases_package_check" },
    { kind: "index", index: "client_quotation_releases_devis_idx" },
    { kind: "trigger", table: "client_quotation_releases", trigger: "client_quotation_releases_immutable" },
  ] } },
  { tag: "0155_quotation_rescrape_jobs", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_rescrape_jobs" },
    { kind: "constraint", table: "quotation_rescrape_jobs", constraint: "quotation_rescrape_jobs_pkey" },
    { kind: "constraint", table: "quotation_rescrape_jobs", constraint: "quotation_rescrape_jobs_devis_id_devis_id_fk" },
    { kind: "column", table: "quotation_rescrape_jobs", column: "owner" },
  ] } },
  { tag: "0154_client_project_budgets", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "client_project_budgets" },
    { kind: "constraint", table: "client_project_budgets", constraint: "client_project_budgets_pkey" },
    { kind: "constraint", table: "client_project_budgets", constraint: "client_project_budgets_project_id_projects_id_fk" },
    { kind: "constraint", table: "client_project_budgets", constraint: "client_project_budgets_entries_array" },
    { kind: "constraint", table: "client_project_budgets", constraint: "client_project_budgets_revision_positive" },
  ] } },
  { tag: "0153_jobs_jotter", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "jobs_jotters" },
    { kind: "constraint", table: "jobs_jotters", constraint: "jobs_jotters_pkey" },
    { kind: "constraint", table: "jobs_jotters", constraint: "jobs_jotters_user_id_users_id_fk" },
    { kind: "constraint", table: "jobs_jotters", constraint: "jobs_jotters_content_length" },
    { kind: "constraint", table: "jobs_jotters", constraint: "jobs_jotters_revision_positive" },
  ] } },
  { tag: "0152_certificate_late_invoice_links", artifact: { kind: "all", artifacts: [
    { kind: "column", table: "certificat_sources", column: "late_association" },
    { kind: "trigger", table: "certificat_sources", trigger: "certificate_late_association_guard" },
  ] } },
  { tag: "0151_contractor_external_deliveries", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "contractor_external_deliveries" },
    { kind: "constraint", table: "contractor_external_deliveries", constraint: "contractor_external_deliveries_pkey" },
    { kind: "constraint", table: "contractor_external_deliveries", constraint: "contractor_external_deliveries_devis_id_fkey" },
    { kind: "constraint", table: "contractor_external_deliveries", constraint: "contractor_external_deliveries_recorded_by_fkey" },
    { kind: "index", index: "contractor_external_deliveries_request_uidx" },
    { kind: "index", index: "contractor_external_deliveries_devis_idx" },
  ] } },
  { tag: "0150_fee_visibility_events", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "fee_visibility_events" },
    { kind: "constraint", table: "fee_visibility_events", constraint: "fee_visibility_events_pkey" },
    { kind: "constraint", table: "fee_visibility_events", constraint: "fee_visibility_events_fee_id_fkey" },
    { kind: "constraint", table: "fee_visibility_events", constraint: "fee_visibility_events_entry_id_fkey" },
    { kind: "constraint", table: "fee_visibility_events", constraint: "fee_visibility_events_action_check" },
    { kind: "constraint", table: "fee_visibility_events", constraint: "fee_visibility_events_reason_check" },
    { kind: "index", index: "fee_visibility_events_record_idx" },
    { kind: "trigger", table: "fee_visibility_events", trigger: "fee_visibility_events_immutable" },
  ] } },
  { tag: "0149_devis_replacements", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "devis_replacements" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_pkey" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_project_id_fkey" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_old_devis_id_fkey" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_new_devis_id_fkey" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_actor_id_fkey" },
    { kind: "constraint", table: "devis_replacements", constraint: "devis_replacements_valid" },
    { kind: "index", index: "devis_replacements_old_unique" },
    { kind: "index", index: "devis_replacements_new_unique" },
    { kind: "index", index: "devis_replacements_project_idx" },
  ] } },
  { tag: "0148_manual_upload_signed_copies", artifact: { kind: "data_only", rerunnable: true,
    reason: "Idempotently drop envelope NOT NULL and reassert manual-upload provenance CHECK; existing automatic envelopes remain mandatory" } },
  { tag:"0147_payment_evidence",artifact:{kind:"all",artifacts:[
    {kind:"column",table:"certificat_payments",column:"note"},
    {kind:"column",table:"certificat_payments",column:"invoice_allocations"},
    {kind:"column",table:"certificat_payments",column:"evidence_storage_key"},
    {kind:"column",table:"certificat_payments",column:"evidence_file_name"},
    {kind:"column",table:"certificat_payments",column:"evidence_hash"},
    {kind:"column",table:"certificat_payments",column:"request_id"},
    {kind:"index",index:"certificat_payments_request_unique"},
  ]}},
  { tag: "0146_supplier_directory", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "archidoc_supplier_directory" },
    { kind: "constraint", table: "archidoc_supplier_directory", constraint: "archidoc_supplier_directory_pkey" },
    { kind: "constraint", table: "archidoc_supplier_directory", constraint: "archidoc_supplier_directory_contractor_id_fkey" },
  ] } },
  { tag: "0145_devis_stage_decisions", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "devis_stage_decisions" },
    { kind: "constraint", table: "devis_stage_decisions", constraint: "devis_stage_decisions_pkey" },
    { kind: "constraint", table: "devis_stage_decisions", constraint: "devis_stage_decisions_reason_check" },
    { kind: "trigger", table: "devis_stage_decisions", trigger: "devis_stage_decisions_immutable" },
  ] } },
  { tag: "0144_invoice_request_decisions", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "invoice_request_decisions" },
    { kind: "constraint", table: "invoice_request_decisions", constraint: "invoice_request_decisions_pkey" },
    { kind: "constraint", table: "invoice_request_decisions", constraint: "invoice_request_decisions_reason_check" },
    { kind: "trigger", table: "invoice_request_decisions", trigger: "invoice_request_decisions_immutable" },
  ] } },
  { tag: "0143_recover_deleted_invoice_intake", artifact: { kind: "data_only", reason: "guarded recovery of deleted Massey draft invoice source and blocked re-upload", rerunnable: true } },
  { tag: "0142_external_works", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "external_works" },
    { kind: "table", table: "external_work_audit" },
    { kind: "constraint", table: "external_works", constraint: "external_works_pkey" },
    { kind: "constraint", table: "external_works", constraint: "external_works_project_id_fkey" },
    { kind: "constraint", table: "external_work_audit", constraint: "external_work_audit_pkey" },
    { kind: "constraint", table: "external_work_audit", constraint: "external_work_audit_entry_id_fkey" },
    { kind: "constraint", table: "external_work_audit", constraint: "external_work_audit_project_id_fkey" },
    { kind: "constraint", table: "external_work_audit", constraint: "external_work_audit_actor_id_fkey" },
    { kind: "index", index: "external_work_audit_project_idx" },
    { kind: "index", index: "external_works_project_reference_unique" },
    { kind: "constraint", table: "external_works", constraint: "external_works_values_check" },
    { kind: "constraint", table: "external_works", constraint: "external_works_state_check" },
    { kind: "trigger", table: "external_work_audit", trigger: "external_work_audit_immutable" },
    { kind: "trigger", table: "external_works", trigger: "external_works_no_delete" },
  ] } },
  { tag: "0141_certificat_architect_invoice", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "certificat_architect_invoices" },
    { kind: "constraint", table: "certificat_architect_invoices", constraint: "certificat_architect_invoices_pkey" },
    { kind: "constraint", table: "certificat_architect_invoices", constraint: "certificat_architect_invoices_certificat_id_fkey" },
    { kind: "constraint", table: "certificat_architect_invoices", constraint: "certificat_architect_invoice_file_pair" },
    { kind: "constraint", table: "certificat_architect_invoices", constraint: "certificat_architect_invoice_confirmation" },
    { kind: "trigger", table: "certificat_architect_invoices", trigger: "certificat_architect_invoice_frozen" },
  ] } },
  { tag: "0140_mn1_alu_description_alignment", artifact: { kind: "data_only", reason: "Guarded user-authorized MN.1.ALU description alignment; preserves money/source/row IDs and records before/after", rerunnable: true } },
  { tag: "0139_architect_quotation_corrections", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_source_baselines" },
    { kind: "constraint", table: "quotation_source_baselines", constraint: "quotation_source_baselines_pkey" },
    { kind: "constraint", table: "quotation_source_baselines", constraint: "quotation_source_baselines_source_digest_check" },
    { kind: "constraint", table: "quotation_source_baselines", constraint: "quotation_source_baselines_ttc_check" },
    { kind: "constraint", table: "quotation_source_baselines", constraint: "quotation_source_baselines_pdf_page_check" },
    { kind: "table", table: "quotation_architect_state" },
    { kind: "constraint", table: "quotation_architect_state", constraint: "quotation_architect_state_pkey" },
    { kind: "constraint", table: "quotation_architect_state", constraint: "quotation_architect_state_revision_check" },
    { kind: "table", table: "quotation_architect_audit" },
    { kind: "constraint", table: "quotation_architect_audit", constraint: "quotation_architect_audit_operation_check" },
    { kind: "index", index: "quotation_architect_audit_devis_idx" },
    { kind: "trigger", table: "quotation_source_baselines", trigger: "quotation_source_baselines_immutable" },
    { kind: "trigger", table: "quotation_architect_audit", trigger: "quotation_architect_audit_immutable" },
    { kind: "trigger", table: "devis", trigger: "devis_architect_source_guard" },
    { kind: "trigger", table: "devis_line_items", trigger: "devis_architect_line_guard" },
    { kind: "trigger", table: "devis_translations", trigger: "devis_architect_translation_guard" },
  ] } },
  { tag: "0138_quotation_extraction_events", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_extraction_events" },
    { kind: "constraint", table: "quotation_extraction_events", constraint: "quotation_extraction_events_kind_check" },
    { kind: "constraint", table: "quotation_extraction_events", constraint: "quotation_extraction_events_effort_minutes_check" },
    { kind: "trigger", table: "quotation_extraction_events", trigger: "quotation_extraction_events_immutable" },
    { kind: "trigger", table: "devis", trigger: "quotation_extraction_attempt_inserted" },
  ] } },
  { tag: "0137_extraction_row_corrections", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "extraction_row_corrections" },
    { kind: "constraint", table: "extraction_row_corrections", constraint: "extraction_row_corrections_reason_check" },
    { kind: "constraint", table: "extraction_row_corrections", constraint: "extraction_row_corrections_fingerprint_key" },
    { kind: "trigger", table: "extraction_row_corrections", trigger: "extraction_row_corrections_immutable" },
  ] } },
  { tag: "0136_missing_source_totals_audit", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "quotation_source_transcriptions" },
    { kind: "constraint", table: "quotation_source_transcriptions", constraint: "quotation_source_transcriptions_reason_check" },
    { kind: "trigger", table: "quotation_source_transcriptions", trigger: "quotation_source_transcriptions_immutable" },
  ] } },
  { tag: "0135_duplicate_extraction_audit", artifact: { kind: "all", artifacts: [
    { kind: "table", table: "duplicate_extraction_audit" },
    { kind: "constraint", table: "duplicate_extraction_audit", constraint: "duplicate_extraction_audit_removed_line_id_key" },
    { kind: "constraint", table: "duplicate_extraction_audit", constraint: "duplicate_extraction_audit_reason_check" },
    { kind: "trigger", table: "duplicate_extraction_audit", trigger: "duplicate_extraction_audit_immutable" },
  ] } },
  { tag: "0000_baseline", artifact: { kind: "table", table: "ai_model_settings" } },
  { tag: "0001_regular_leo", artifact: { kind: "column", table: "projects", column: "archived_at" } },
  { tag: "0002_lot_catalog", artifact: { kind: "table", table: "lot_catalog" } },
  { tag: "0003_devis_translations", artifact: { kind: "table", table: "devis_translations" } },
  { tag: "0004_slimy_the_spike", artifact: { kind: "column", table: "devis_translations", column: "approved_at" } },
  { tag: "0005_gray_leech", artifact: { kind: "column", table: "lot_catalog", column: "description_uk" } },
  { tag: "0006_milky_starjammers", artifact: { kind: "table", table: "devis_ref_edits" } },
  { tag: "0007_document_parsing_model_refresh", artifact: { kind: "data_only", reason: "AI model setting UPDATE; no schema artifact" } },
  { tag: "0008_wakeful_masked_marvel", artifact: { kind: "column", table: "contractors", column: "archidoc_orphaned_at" } },
  { tag: "0009_slow_slyde", artifact: { kind: "table", table: "invoice_ref_edits" } },
  { tag: "0010_contractors_siret_check", artifact: { kind: "data_only", reason: "SIRET normalisation + check constraint; covered by #129 follow-up for constraint drift" } },
  { tag: "0011_wooden_selene", artifact: { kind: "data_only", reason: "archidoc_contractors SIRET constraint addition; covered by #129 follow-up" } },
  { tag: "0012_messy_black_queen", artifact: { kind: "table", table: "archidoc_siret_issues" } },
  { tag: "0013_bent_cardiac", artifact: { kind: "table", table: "wish_list_items" } },
  { tag: "0014_handy_wolfsbane", artifact: { kind: "data_only", reason: "DROP COLUMN only; absence-checks fragile to later reintroduction" } },
  { tag: "0015_little_ender_wiggin", artifact: { kind: "table", table: "devis_check_messages" } },
  { tag: "0016_next_human_cannonball", artifact: { kind: "column", table: "devis_check_tokens", column: "expires_at" } },
  { tag: "0017_backfill_devis_check_token_expiry", artifact: { kind: "data_only", reason: "expires_at backfill UPDATE; no schema artifact" } },
  { tag: "0018_outstanding_kinsey_walden", artifact: { kind: "table", table: "rate_limit_buckets" } },
  { tag: "0019_numerous_drax", artifact: { kind: "column", table: "devis_line_items", column: "pdf_page_hint" } },
  { tag: "0020_per_line_pdf_bbox", artifact: { kind: "column", table: "devis_line_items", column: "pdf_bbox" } },
  { tag: "0021_reapply_pdf_page_hint_and_bbox", artifact: { kind: "data_only", reason: "Idempotent re-apply of 0019/0020 columns; same artifacts as those entries" } },
  { tag: "0022_post_merge_transient_failures", artifact: { kind: "table", table: "post_merge_transient_failures" } },
  { tag: "0023_database_identity", artifact: { kind: "table", table: "__database_identity" } },
  { tag: "0024_devis_signoff_workflow", artifact: { kind: "table", table: "client_checks" } },
  { tag: "0025_archisign_envelope_tracking", artifact: { kind: "column", table: "devis", column: "archisign_access_url" } },
  { tag: "0026_archidoc_mirror_reconciliation", artifact: { kind: "column", table: "archidoc_contractors", column: "source_base_url" } },
  { tag: "0027_design_contracts", artifact: { kind: "table", table: "design_contracts" } },
  { tag: "0028_design_contract_parties", artifact: { kind: "column", table: "design_contracts", column: "client_name" } },
  { tag: "0029_devis_structured_lot_code", artifact: { kind: "column", table: "devis", column: "lot_ref_text" } },
  { tag: "0030_user_gmail_polling", artifact: { kind: "column", table: "users", column: "gmail_refresh_token" } },
  { tag: "0031_wish_list_images", artifact: { kind: "column", table: "wish_list_items", column: "image_storage_keys" } },
  { tag: "0032_drive_auto_upload", artifact: { kind: "column", table: "lots", column: "drive_folder_id" } },
  { tag: "0033_drive_uploads_scrape_kind", artifact: { kind: "table", table: "drive_uploads" } },
  { tag: "0034_devis_fee_percentage_override", artifact: { kind: "column", table: "devis", column: "fee_percentage_override" } },
  { tag: "0035_devis_signed_pdf", artifact: { kind: "column", table: "devis", column: "signed_pdf_storage_key" } },
  { tag: "0036_devis_signed_pdf_retry", artifact: { kind: "column", table: "devis", column: "signed_pdf_next_attempt_at" } },
  { tag: "0037_devis_acompte", artifact: { kind: "column", table: "devis", column: "acompte_state" } },
  { tag: "0038_pennylane_pushes", artifact: { kind: "table", table: "pennylane_pushes" } },
  { tag: "0039_contractor_banking_details", artifact: { kind: "column", table: "contractors", column: "iban" } },
  { tag: "0040_devis_archisign_signer_message", artifact: { kind: "column", table: "devis", column: "archisign_signer_message" } },
  { tag: "0041_project_intake_documents", artifact: { kind: "table", table: "project_intake_documents" } },
  { tag: "0042_intake_jobs", artifact: { kind: "table", table: "intake_jobs" } },
  { tag: "0043_overlap_detection", artifact: { kind: "table", table: "overlap_cases" } },
  { tag: "0044_devis_accounting_state", artifact: { kind: "column", table: "devis", column: "accounting_state" } },
  { tag: "0045_compte_prorata_retenue", artifact: { kind: "column", table: "projects", column: "prorata_percentage" } },
  { tag: "0046_reanalyze_smith_1304_intake", artifact: { kind: "data_only", reason: "One-shot re-queue of the parked SMITH 1304 intake document after the rasteriser fix; no schema artifact" } },
  { tag: "0047_revert_dvt0000941_false_sent", artifact: { kind: "data_only", reason: "One-shot revert of devis DVT0000941 falsely marked sent_to_client without an Archisign envelope (Task #257); no schema artifact" } },
  { tag: "0048_devis_archisign_subject_drift", artifact: { kind: "column", table: "devis", column: "archisign_subject_drift_at" } },
  { tag: "0049_devis_archisign_body_drift", artifact: { kind: "column", table: "devis", column: "archisign_body_drift_at" } },
  { tag: "0050_devis_manual_signoff", artifact: { kind: "column", table: "devis", column: "signed_off_via" } },
  { tag: "0051_email_documents_intake_tombstone", artifact: { kind: "column", table: "email_documents", column: "intake_deleted_at" } },
  { tag: "0052_resolve_false_line_items_advisory", artifact: { kind: "data_only", reason: "one-shot resolve of false line_items_total_mismatch advisory on DVP0000785; no schema artifact" } },
  { tag: "0053_devis_line_contexts", artifact: { kind: "table", table: "devis_line_contexts" } },
  { tag: "0054_devis_translations_contexts_version", artifact: { kind: "column", table: "devis_translations", column: "contexts_version" } },
  { tag: "0055_email_documents_processing_retry", artifact: { kind: "column", table: "email_documents", column: "processing_attempts" } },
  { tag: "0056_project_documents_source_unique", artifact: { kind: "data_only", reason: "dedupe + partial unique index swap on project_documents.source_email_document_id; no table/column artifact" } },
  { tag: "0057_email_backlog_dump", artifact: { kind: "data_only", reason: "one-shot beta-reset backlog dump: pending/processing email_documents received before 2026-08-10 07:00Z moved to terminal 'skipped'" } },
  { tag: "0058_email_backlog_intake_cleanup", artifact: { kind: "data_only", reason: "tombstone skipped email docs and delete their un-routed intake mirrors (+cascaded intake_jobs) so dumped backlog cannot flow through the intake pipeline" } },
  { tag: "0059_draft_reopen_events", artifact: { kind: "table", table: "draft_reopen_events" } },
  { tag: "0060_dvp0000661_merge_fragment_line7", artifact: { kind: "data_only", reason: "One-shot line-fragment merge on prod devis DVP0000661 (Task #357, guarded no-op elsewhere); no schema artifact" } },
  { tag: "0061_devis_cost_analyses", artifact: { kind: "table", table: "devis_cost_analyses" } },
  { tag: "0062_cost_analysis_fingerprint", artifact: { kind: "column", table: "devis_cost_analyses", column: "quotation_fingerprint" } },
  { tag: "0063_client_project_share", artifact: { kind: "table", table: "client_project_share_tokens" } },
  { tag: "0064_client_checks_line_item", artifact: { kind: "column", table: "client_checks", column: "devis_line_item_id" } },
  { tag: "0065_client_project_share_audit", artifact: { kind: "table", table: "client_project_share_audit" } },
  { tag: "0066_client_project_share_url_enc", artifact: { kind: "column", table: "client_project_share_tokens", column: "encrypted_share_url" } },
  { tag: "0067_archidoc_link_lookup_misses", artifact: { kind: "table", table: "archidoc_link_lookup_misses" } },
  { tag: "0068_architect_fee_invoices", artifact: { kind: "table", table: "architect_fee_invoices" } },
  { tag: "0069_architect_fee_invoice_confirm", artifact: { kind: "table", table: "architect_fee_invoice_events" } },
  { tag: "0070_works_fee_correlation", artifact: { kind: "column", table: "architect_fee_invoices", column: "devis_number" } },
  { tag: "0071_evidence_attachments", artifact: { kind: "table", table: "marche_documents" } },
  { tag: "0072_marche_documents_source_unique", artifact: { kind: "data_only", reason: "index swap: plain source_intake_document_id index replaced by a partial UNIQUE index; no table/column artifact (same rationale as 0056)" } },
  { tag: "0073_situations_source_unique", artifact: { kind: "data_only", reason: "index swap on situations.source_intake_document_id: plain index replaced by a partial UNIQUE index; no table/column artifact (same rationale as 0056/0072)" } },
  { tag: "0074_certificat_seal", artifact: { kind: "column", table: "certificats", column: "pdf_storage_key" } },
  { tag: "0075_certificat_version_guard", artifact: { kind: "column", table: "certificats", column: "version" } },
  { tag: "0076_situation_review", artifact: { kind: "column", table: "situation_lines", column: "check_status" } },
  { tag: "0077_situation_lines_unique", artifact: { kind: "data_only", reason: "UNIQUE index on situation_lines(situation_id, devis_line_item_id); no new table/column artifact (same rationale as 0056/0072/0073)" } },
  { tag: "0078_certificat_reissue", artifact: { kind: "column", table: "certificats", column: "reissued_from_certificat_id" } },
  { tag: "0079_certificat_status_check", artifact: { kind: "data_only", reason: "adds a CHECK constraint on certificats.status only — no table/column artifact to probe" } },
  { tag: "0080_acompte_recoupment", artifact: { kind: "column", table: "certificats", column: "cumulative_acompte_recoupment" } },
  { tag: "0081_certificat_tva_regime", artifact: { kind: "column", table: "certificats", column: "tva_rate_percent" } },
  { tag: "0082_certificat_solde_retenue_release", artifact: { kind: "column", table: "certificats", column: "is_solde" } },
  { tag: "0083_certificat_payments", artifact: { kind: "table", table: "certificat_payments" } },
  { tag: "0084_certificat_payment_suggestions", artifact: { kind: "table", table: "certificat_payment_suggestions" } },
  { tag: "0085_project_communications_sent_via_user", artifact: { kind: "column", table: "project_communications", column: "sent_via_user_id" } },
  { tag: "0086_certificat_tva_rate_source", artifact: { kind: "column", table: "certificats", column: "tva_rate_source" } },
  { tag: "0087_acompte_certificat_no_invoice", artifact: { kind: "column", table: "certificats", column: "acompte_devis_id" } },
  { tag: "0120_acompte_no_invoice_payment_audit", artifact: { kind: "table", table: "acompte_no_invoice_payments" } },
  { tag: "0121_intake_project_identity_resolution", artifact: { kind: "table", table: "intake_project_identity_resolutions" } },
  { tag: "0122_invoice_intake_source_unique", artifact: { kind: "column", table: "invoices", column: "source_intake_document_id" } },
  { tag: "0123_invoice_acompte_application", artifact: { kind: "table", table: "invoice_acompte_applications" } },
  { tag: "0124_refire_invoice_acompte_application_backfill", artifact: { kind: "data_only", reason: "guarded re-fire of the 0123 invoice opening-deposit application backfill; resolves only arithmetic-proven false netAPayer warnings/advisories", rerunnable: true } },
  { tag: "0125_invoice_acompte_invoice_seal", artifact: { kind: "trigger", table: "invoices", trigger: "invoice_acompte_invoice_seal_trg" } },
  {
    tag: "0126_intake_manual_promotion",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "column", table: "devis", column: "source_intake_document_id" },
        { kind: "column", table: "devis", column: "manual_intake_review_required" },
        { kind: "column", table: "devis", column: "manual_intake_reviewed_at" },
        { kind: "column", table: "devis", column: "manual_intake_reviewed_by_user_id" },
        { kind: "constraint", table: "devis", constraint: "devis_manual_intake_reviewed_by_user_id_users_id_fk" },
        { kind: "column", table: "invoices", column: "manual_intake_review_required" },
        { kind: "column", table: "invoices", column: "manual_intake_reviewed_at" },
        { kind: "column", table: "invoices", column: "manual_intake_reviewed_by_user_id" },
        { kind: "constraint", table: "invoices", constraint: "invoices_manual_intake_reviewed_by_user_id_users_id_fk" },
        { kind: "index", index: "devis_source_intake_document_unique" },
        { kind: "table", table: "intake_manual_promotions" },
        { kind: "constraint", table: "intake_manual_promotions", constraint: "intake_manual_promotions_note_check" },
        { kind: "trigger", table: "intake_manual_promotions", trigger: "intake_manual_promotions_immutable_trg" },
        { kind: "trigger", table: "devis", trigger: "devis_intake_source_immutable_trg" },
      ],
    },
  },
  { tag: "0088_gmail_processed_messages", artifact: { kind: "table", table: "gmail_processed_messages" } },
  { tag: "0089_gmail_message_failures", artifact: { kind: "table", table: "gmail_message_failures" } },
  { tag: "0090_contractor_receipt_suggestions", artifact: { kind: "column", table: "certificat_payment_suggestions", column: "kind" } },
  { tag: "0091_communications_archive", artifact: { kind: "column", table: "project_communications", column: "archived_at" } },
  { tag: "0092_email_doc_fingerprint", artifact: { kind: "column", table: "email_documents", column: "content_fingerprint" } },
  { tag: "0093_app_settings", artifact: { kind: "table", table: "app_settings" } },
  { tag: "0094_backfill_certificat_sent_status", artifact: { kind: "data_only", reason: "one-shot backfill advancing already-emailed certificats from ready to sent — no schema change", rerunnable: true } },
  { tag: "0095_refire_certificat_sent_backfill", artifact: { kind: "data_only", reason: "re-fire of the 0094 backfill, which was tracker-stamped in prod without executing; identical idempotent UPDATE", rerunnable: true } },
  { tag: "0096_pv_reception_gate", artifact: { kind: "column", table: "marches", column: "pv_reception_status" } },
  { tag: "0097_milestone_payment_suggestions", artifact: { kind: "table", table: "milestone_payment_suggestions" } },
  { tag: "0098_devis_notes", artifact: { kind: "column", table: "devis", column: "notes" } },
  { tag: "0099_certificat_transfer_ref", artifact: { kind: "column", table: "certificats", column: "payment_transfer_ref" } },
  { tag: "0100_reassert_fee_event_action_chk", artifact: { kind: "data_only", reason: "re-asserts the architect_fee_invoice_events action CHECK (incl. 'milestone_paid') after production constraint drift; guarded DROP IF EXISTS + re-ADD is idempotent, so safe for self-heal execution", rerunnable: true } },
  { tag: "0101_allow_grouped_milestone_invoice_refs", artifact: { kind: "data_only", reason: "replaces global invoice-reference uniqueness with captured-only uniqueness so manual milestone payments may share one grouped invoice number; guarded index swap is idempotent", rerunnable: true } },
  { tag: "0102_devis_pv_closure", artifact: { kind: "column", table: "devis", column: "closure_state" } },
  { tag: "0103_devis_closure_pv_snapshot", artifact: { kind: "column", table: "devis", column: "closure_marche_id" } },
  { tag: "0104_planning_envelope_mvp", artifact: { kind: "table", table: "planning_envelopes" } },
  { tag: "0105_planning_envelope_constraints", artifact: { kind: "column", table: "planning_revision_sources", column: "mime_type" } },
  { tag: "0106_planning_envelope_immutability", artifact: { kind: "data_only", reason: "guarded trigger/function DDL enforcing immutable approved planning facts and append-only events", rerunnable: true } },
  { tag: "0107_planning_revision_cascade_cleanup", artifact: { kind: "data_only", reason: "replaces the approved-revision guard so project aggregate cascades can clear circular promotion FKs", rerunnable: true } },
  { tag: "0108_planning_promotion_stamp_guard", artifact: { kind: "data_only", reason: "replaces the approved-revision guard to validate initial promotion targets and freeze supersession audit", rerunnable: true } },
  { tag: "0109_devis_planning_provenance_guard", artifact: { kind: "data_only", reason: "guarded trigger/function DDL enforcing immutable validated devis-to-planning provenance", rerunnable: true } },
  { tag: "0110_planning_provenance_deferred_link", artifact: { kind: "data_only", reason: "replaces the devis provenance guard with complete-line validation and adds a deferred reciprocal-link constraint trigger", rerunnable: true } },
  {
    tag: "0111_planning_import_jobs",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "table", table: "planning_import_jobs" },
        { kind: "constraint", table: "planning_import_jobs", constraint: "planning_import_jobs_terminal_shape_chk" },
        { kind: "index", index: "planning_import_jobs_revision_unique" },
        { kind: "trigger", table: "planning_import_jobs", trigger: "planning_import_job_lifecycle_trg" },
      ],
    },
  },
  {
    tag: "0112_archidoc_supplier_partners",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "column", table: "archidoc_contractors", column: "partner_type" },
        { kind: "constraint", table: "archidoc_contractors", constraint: "archidoc_contractors_partner_type_chk" },
        { kind: "column", table: "contractors", column: "archidoc_partner_type" },
        { kind: "constraint", table: "contractors", constraint: "contractors_archidoc_partner_type_chk" },
      ],
    },
  },
  {
    tag: "0113_archidoc_technical_lots",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "table", table: "archidoc_technical_lots" },
        { kind: "constraint", table: "archidoc_technical_lots", constraint: "archidoc_technical_lots_lifecycle_chk" },
        { kind: "table", table: "archidoc_technical_lot_catalogue" },
        { kind: "constraint", table: "archidoc_technical_lot_catalogue", constraint: "archidoc_technical_lot_catalogue_singleton_chk" },
        { kind: "column", table: "planning_revisions", column: "archidoc_technical_lot_id" },
        { kind: "constraint", table: "planning_revisions", constraint: "planning_revisions_archidoc_technical_lot_id_fk" },
        { kind: "index", index: "planning_revisions_archidoc_technical_lot_id_idx" },
        { kind: "trigger", table: "planning_revisions", trigger: "planning_revision_immutable_trg" },
      ],
    },
  },
  {
    tag: "0114_planning_uploaded_draft_delete",
    artifact: {
      kind: "trigger",
      table: "planning_revisions",
      trigger: "planning_uploaded_draft_delete_guard_trg",
    },
  },
  {
    tag: "0115_supplier_certificate_track",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "column", table: "certificats", column: "certificate_track" },
        {
          kind: "constraint",
          table: "certificats",
          constraint: "certificats_certificate_track_check",
        },
      ],
    },
  },
  {
    tag: "0116_supplier_payment_readiness_sync",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "table", table: "archidoc_supplier_payment_readiness" },
        {
          kind: "constraint",
          table: "archidoc_supplier_payment_readiness",
          constraint:
            "archidoc_supplier_payment_readiness_sequence_chk",
        },
        { kind: "table", table: "archidoc_supplier_payment_assignments" },
        {
          kind: "constraint",
          table: "archidoc_supplier_payment_assignments",
          constraint:
            "archidoc_supplier_payment_assignments_supplier_archidoc_id_archidoc_supplier_payment_readiness_supplier_archidoc_id_fk",
        },
        {
          kind: "index",
          index: "archidoc_supplier_payment_assignments_supplier_idx",
        },
        {
          kind: "index",
          index: "archidoc_supplier_payment_assignments_project_idx",
        },
        { kind: "table", table: "archidoc_supplier_payment_cursor" },
        {
          kind: "constraint",
          table: "archidoc_supplier_payment_cursor",
          constraint: "archidoc_supplier_payment_cursor_singleton_chk",
        },
      ],
    },
  },
  {
    tag: "0117_planning_candidate_delete_any_stage",
    artifact: {
      kind: "all",
      artifacts: [
        { kind: "table", table: "planning_revision_line_reviews" },
        {
          kind: "trigger",
          table: "planning_revisions",
          trigger: "planning_uploaded_draft_delete_guard_trg",
        },
      ],
    },
  },
  {
    tag: "0118_restore_planning_audit_guards",
    artifact: {
      kind: "trigger",
      table: "planning_revisions",
      trigger: "planning_revision_immutable_trg",
    },
  },
  {
    tag: "0119_planning_line_review_promotion_guard",
    artifact: {
      kind: "trigger",
      table: "planning_revision_line_reviews",
      trigger: "planning_line_review_promotion_guard_trg",
    },
  },
  {
    tag: "0127_protect_client_link_communications",
    artifact: {
      // Expand phase: production must receive and backfill the nullable
      // encrypted-body column before its two legacy client-link rows can
      // satisfy the strict CHECK constraint. Restore the constraint artifact
      // requirement in the contract phase after that production backfill.
      kind: "column",
      table: "project_communications",
      column: "encrypted_body",
    },
  },
  {
    tag: "0128_certificat_tva_evidence_kind",
    artifact: {
      kind: "all",
      artifacts: [
        {
          kind: "column",
          table: "certificats",
          column: "tva_evidence_kind",
        },
        {
          kind: "constraint",
          table: "certificats",
          constraint: "certificats_tva_evidence_kind_chk",
        },
      ],
    },
  },
  {
    tag: "0129_invoice_certificate_source_seal",
    artifact: {
      kind: "all",
      artifacts: [
        {
          kind: "trigger",
          table: "certificat_sources",
          trigger: "certificat_sources_invoice_lock_trg",
        },
        {
          kind: "trigger",
          table: "invoices",
          trigger: "invoice_certificate_source_seal_trg",
        },
      ],
    },
  },
  {
    tag: "0130_certificat_tva_evidence_devis",
    artifact: {
      kind: "all",
      artifacts: [
        {
          kind: "column",
          table: "certificats",
          column: "tva_evidence_devis_id",
        },
        {
          kind: "constraint",
          table: "certificats",
          constraint: "certificats_tva_evidence_devis_id_devis_id_fk",
        },
      ],
    },
  },
  {
    tag: "0131_automatic_signed_devis_contractor_copies",
    artifact: {
      kind: "all",
      artifacts: [
        {
          kind: "column",
          table: "devis",
          column: "signed_pdf_archisign_envelope_id",
        },
        {
          kind: "column",
          table: "project_communications",
          column: "related_devis_id",
        },
        {
          kind: "table",
          table: "signed_devis_copy_notices",
        },
      ],
    },
  },
  {
    tag: "0132_signed_devis_copy_intent_hardening",
    artifact: {
      kind: "constraint",
      table: "signed_devis_copy_notices",
      constraint: "signed_devis_copy_notices_intended_contractor_id_contractors_id_fk",
    },
  },
  {
    tag: "0134_devis_supporting_pdfs",
    artifact: { kind: "table", table: "devis_supporting_pdfs" },
  },
  {
    tag: "0133_manual_signed_devis_contractor_copy",
    artifact: {
      kind: "all",
      artifacts: [
        {
          kind: "column",
          table: "signed_devis_copy_notices",
          column: "source",
        },
        {
          kind: "column",
          table: "signed_devis_copy_notices",
          column: "request_id",
        },
        {
          kind: "column",
          table: "signed_devis_copy_notices",
          column: "requested_by_user_id",
        },
        {
          kind: "column",
          table: "signed_devis_copy_notices",
          column: "confirmation_snapshot",
        },
        {
          kind: "index",
          index: "signed_devis_copy_notices_automatic_devis_envelope_uidx",
        },
        {
          kind: "index",
          index: "signed_devis_copy_notices_manual_request_uidx",
        },
        {
          kind: "constraint",
          table: "signed_devis_copy_notices",
          constraint: "signed_devis_copy_notices_requested_by_user_id_users_id_fk",
        },
      ],
    },
  },
];

interface JournalFile {
  entries: Array<{ tag: string; when: number }>;
}

function readJournal(migrationsFolder: string): JournalFile {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  return JSON.parse(fs.readFileSync(journalPath, "utf-8")) as JournalFile;
}

async function tableExists(pool: pg.Pool, table: string): Promise<boolean> {
  const r = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = $1
     ) AS exists`,
    [table],
  );
  return r.rows[0]?.exists === true;
}

async function columnExists(
  pool: pg.Pool,
  table: string,
  column: string,
): Promise<boolean> {
  const r = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = $1
          AND column_name = $2
     ) AS exists`,
    [table, column],
  );
  return r.rows[0]?.exists === true;
}

async function constraintExists(
  pool: pg.Pool,
  table: string,
  constraint: string,
): Promise<boolean> {
  const r = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = $1
          AND c.conname = $2
     ) AS exists`,
    [table, constraint],
  );
  return r.rows[0]?.exists === true;
}

async function indexExists(pool: pg.Pool, index: string): Promise<boolean> {
  const r = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [`public.${index}`],
  );
  return r.rows[0]?.exists === true;
}

async function triggerExists(
  pool: pg.Pool,
  table: string,
  trigger: string,
): Promise<boolean> {
  const r = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM pg_trigger tr
         JOIN pg_class t ON t.oid = tr.tgrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = $1
          AND tr.tgname = $2
          AND NOT tr.tgisinternal
     ) AS exists`,
    [table, trigger],
  );
  return r.rows[0]?.exists === true;
}

function describe(a: ArtifactKind): string {
  switch (a.kind) {
    case "table":
      return `table public.${a.table}`;
    case "column":
      return `column public.${a.table}.${a.column}`;
    case "constraint":
      return `constraint public.${a.table}.${a.constraint}`;
    case "index":
      return `index public.${a.index}`;
    case "trigger":
      return `trigger public.${a.table}.${a.trigger}`;
    case "all":
      return a.artifacts.map(describe).join(" + ");
    case "data_only":
      return `<data-only: ${a.reason}>`;
  }
}

async function probe(pool: pg.Pool, a: ArtifactKind): Promise<boolean> {
  switch (a.kind) {
    case "table":
      return tableExists(pool, a.table);
    case "column":
      return columnExists(pool, a.table, a.column);
    case "constraint":
      return constraintExists(pool, a.table, a.constraint);
    case "index":
      return indexExists(pool, a.index);
    case "trigger":
      return triggerExists(pool, a.table, a.trigger);
    case "all":
      for (const artifact of a.artifacts) {
        if (!(await probe(pool, artifact))) return false;
      }
      return true;
    case "data_only":
      // No artifact to probe; treat as "true" so absence/presence
      // checks always agree with whatever the tracker says.
      return true;
  }
}

export interface SchemaPresenceOptions {
  pool: pg.Pool;
  migrationsFolder?: string;
}

/**
 * Walk the journal in order and assert schema-vs-tracker agreement.
 *
 * Throws on the first mismatch with a precise message naming the
 * offending migration tag, the artifact, and which direction the
 * drift is in. Aborts the boot.
 */
export async function assertSchemaMatchesTracker(
  opts: SchemaPresenceOptions,
): Promise<void> {
  const migrationsFolder = opts.migrationsFolder ?? resolveMigrationsFolder();
  const journal = readJournal(migrationsFolder);

  // Coverage check: every journal entry must be in MIGRATION_ARTIFACTS.
  const covered = new Set(MIGRATION_ARTIFACTS.map((m) => m.tag));
  const uncovered = journal.entries.filter((e) => !covered.has(e.tag));
  if (uncovered.length > 0) {
    const tags = uncovered.map((e) => e.tag).join(", ");
    const msg = `[migrate] FATAL — schema-presence check missing artifact entry for journal tag(s): ${tags}. Add one entry per migration to MIGRATION_ARTIFACTS in server/operations/schema-presence-check.ts.`;
    console.error(msg);
    throw new Error(msg);
  }

  // The tracker table may not exist on a brand-new database: drizzle
  // creates it inside migrate(), and we run before migrate(). In that
  // case treat the "applied" set as empty — every artifact must also
  // be absent for the check to pass, which is the correct invariant
  // for a fresh DB. Use to_regclass to probe without throwing.
  const trackerTable = await opts.pool.query<{ reg: string | null }>(
    `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`,
  );
  const trackerExists = trackerTable.rows[0]?.reg != null;
  // Read all tracker created_at values once. We match by created_at
  // (which drizzle sets to the journal entry's `when` value — see
  // drizzle-orm/migrator.cjs `folderMillis`) rather than by hash,
  // because hashes change whenever a migration .sql file is edited
  // post-application (idempotency tweaks, comment fixes, line-ending
  // normalisation). The `when` value is the journal's immutable
  // identifier and survives such edits, so matching on it gives a
  // stable "was this migration applied?" signal that doesn't false-
  // positive on benign file rewrites.
  const trackerWhens = new Set<number>();
  if (trackerExists) {
    const trackerRows = await opts.pool.query<{ created_at: string | null }>(
      `SELECT created_at FROM drizzle.__drizzle_migrations`,
    );
    for (const r of trackerRows.rows) {
      const v = r.created_at == null ? null : Number(r.created_at);
      if (v != null && Number.isFinite(v)) trackerWhens.add(v);
    }
  }

  // For each journal entry, decide whether the tracker claims it
  // applied (by `when` ↔ `created_at`) and probe the artifact.
  // We collect both directions of drift so we can decide between
  // self-heal (only "tracker behind, schema forward" entries) and
  // hard-abort (any "tracker forward, schema behind" entries).
  const trackerBehindEntries: Array<{ tag: string; artifact: ArtifactKind }> = [];
  const trackerForwardEntries: Array<{ tag: string; artifact: ArtifactKind; when: number }> = [];
  const pendingSchemaEntries: Array<{ tag: string; artifact: ArtifactKind }> = [];

  for (const entry of journal.entries) {
    const artifact = MIGRATION_ARTIFACTS.find((m) => m.tag === entry.tag)!.artifact;
    if (artifact.kind === "data_only") continue;

    const trackerSaysApplied = trackerWhens.has(entry.when);
    const present = await probe(opts.pool, artifact);

    if (trackerSaysApplied && !present) {
      trackerForwardEntries.push({ tag: entry.tag, artifact, when: entry.when });
    } else if (!trackerSaysApplied && present) {
      trackerBehindEntries.push({ tag: entry.tag, artifact });
    } else if (!trackerSaysApplied && !present) {
      pendingSchemaEntries.push({ tag: entry.tag, artifact });
    }
  }

  // "Tracker forward, schema behind" is genuine drift (the artifact
  // was dropped manually after the tracker recorded the apply, or a
  // partial-apply lost the DDL between drizzle's tracker insert and
  // the SQL commit). We have no safe automatic remediation — abort.
  if (trackerForwardEntries.length > 0) {
    const first = trackerForwardEntries[0];
    const msg = `[migrate] FATAL — schema drift: ${first.tag} claims applied (tracker has a row with created_at=${first.when}) but ${describe(first.artifact)} is missing. Either restore the artifact or remove the tracker row, then redeploy.`;
    console.error(msg);
    throw new Error(msg);
  }

  // "Tracker behind, schema forward" is the recoverable direction:
  // Replit's publish-time DDL applied the schema but did not insert
  // the corresponding rows into drizzle.__drizzle_migrations. We
  // self-heal by invoking the same reconcile script the operator
  // would have run by hand (per the original FATAL message). Safe
  // because:
  //   1. reconcileTracker only writes to drizzle.__drizzle_migrations,
  //      never to schema.
  //   2. It refuses to write if the tracker contains hashes not in
  //      the journal (would mean an unknown migration was applied).
  //   3. It only inserts rows whose hashes are derived from .sql
  //      files already on disk in this deployment, so the tracker
  //      ends up consistent with what subsequent migrate() runs would
  //      consider "already applied".
  // After self-heal, re-read the tracker and re-verify; if either
  // direction of drift remains, abort.
  if (trackerBehindEntries.length > 0) {
    const tags = trackerBehindEntries.map((e) => e.tag).join(", ");
    if (pendingSchemaEntries.length > 0) {
      const pendingTags = pendingSchemaEntries.map((e) => e.tag).join(", ");
      console.warn(
        `[migrate] tracker-behind artifacts detected (${tags}), but unapplied schema migration(s) remain (${pendingTags}); deferring tracker repair to ordered migration replay.`,
      );
      return;
    }
    console.warn(
      `[migrate] tracker-behind drift detected for ${trackerBehindEntries.length} migration(s) (${tags}); attempting self-heal via reconcileTracker.`,
    );
    // Task #561 — reconcileTracker blanket-inserts a tracker row for EVERY
    // journal entry missing from the tracker, including pending `data_only`
    // migrations whose SQL has NOT run yet (they are skipped by the drift
    // probe above, so they can be pending without being "behind"). Stamping
    // them as applied without executing them silently swallows their one-shot
    // UPDATEs — exactly what happened to the 0094 certificat backfill in
    // production. So before reconciling, execute the SQL of every pending
    // data-only migration explicitly flagged `rerunnable` (an audited
    // promise of idempotent, DDL-free DML — see MIGRATION_ARTIFACTS doc),
    // in journal order. The flag gate matters: many historical data_only
    // entries contain unguarded DDL (constraints, drops) whose tracker row
    // can legitimately be missing while their SQL already applied —
    // re-executing those would crash a valid recovery. Rerunnable DML is
    // safe both ways: if it already ran it's a no-op, and a crash between
    // this execution and the tracker insert just re-runs it next boot.
    const pendingDataOnly = journal.entries
      .filter((e) => {
        const artifact = MIGRATION_ARTIFACTS.find((m) => m.tag === e.tag)!.artifact;
        return artifact.kind === "data_only" && artifact.rerunnable === true && !trackerWhens.has(e.when);
      })
      .sort((a, b) => a.when - b.when);
    for (const entry of pendingDataOnly) {
      const sqlPath = path.join(migrationsFolder, `${entry.tag}.sql`);
      const raw = fs.readFileSync(sqlPath, "utf-8");
      const statements = raw
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      console.warn(
        `[migrate] executing pending data-only migration ${entry.tag} (${statements.length} statement(s)) before tracker reconcile — reconcile alone would stamp it applied without running it.`,
      );
      const client = await opts.pool.connect();
      try {
        await client.query("BEGIN");
        for (const stmt of statements) {
          await client.query(stmt);
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(
          `[migrate] FATAL — pending data-only migration ${entry.tag} failed during self-heal: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        client.release();
      }
    }
    const { reconcileTracker } = await import(
      "../../scripts/reconcile-drizzle-tracker"
    );
    const result = await reconcileTracker({
      pool: opts.pool,
      migrationsFolder,
      apply: true,
      log: (m) => console.log(m),
    });
    console.log(
      `[migrate] self-heal complete — inserted ${result.toInsert.length} tracker row(s); tracker now has ${result.trackerCountAfter} rows (journal: ${result.journalCount}).`,
    );
    // Re-verify after self-heal: read the tracker fresh and confirm
    // every previously-behind entry is now present.
    const reread = await opts.pool.query<{ created_at: string | null }>(
      `SELECT created_at FROM drizzle.__drizzle_migrations`,
    );
    const healedWhens = new Set<number>();
    for (const r of reread.rows) {
      const v = r.created_at == null ? null : Number(r.created_at);
      if (v != null && Number.isFinite(v)) healedWhens.add(v);
    }
    for (const entry of journal.entries) {
      if (!healedWhens.has(entry.when)) {
        const msg = `[migrate] FATAL — self-heal did not insert tracker row for ${entry.tag} (when=${entry.when}); aborting.`;
        console.error(msg);
        throw new Error(msg);
      }
    }
  }
}
