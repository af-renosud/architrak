/**
 * Background email-document housekeeping.
 *
 * Since the document inbox (gate v5), emailed PDFs are NOT analysed on
 * arrival: the Gmail monitor admits only Devis / Facture / Situation /
 * Honoraires naming a live project and drops an inbox card; AI parsing runs
 * only when the architect files the card. This sweeper keeps the retention
 * passes (irrelevant cleanup, stale reclaim, parked expiry, skipped purge)
 * and drains the one-shot inbox clean-up object queue.
 */
import { storage } from "../storage";
import { getEmailIntakeCutoff } from "./email-intake-cutoff";
import { cleanupIrrelevantEmailDocuments } from "./irrelevant-email-cleanup";
import { drainInboxCleanupObjects } from "./intake/inbox-cleanup-objects";

const SWEEP_INTERVAL_MS = 60_000;

// Task #503 — retention window for parked low-value documents
// (low_relevance / unmatched_sender). After this, they auto-expire to
// terminal 'skipped' with an audit note (never deleted; still visible under
// the Skipped filter). 'archived_project_candidate' never expires.
const PARKED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const PROCESSING_STALE_MS = 15 * 60_000;

let timer: NodeJS.Timeout | null = null;
let sweeping = false;

export async function sweepPendingEmailDocuments(): Promise<void> {
  // A batch of extractions can outlast the tick interval; never overlap.
  if (sweeping) return;
  sweeping = true;
  try {
    try {
      await cleanupIrrelevantEmailDocuments();
    } catch {
      console.warn("[EmailDocProcessor] Irrelevant-document cleanup deferred; retry next sweep.");
    }
    const reclaimed = await storage.reclaimStaleProcessingEmailDocuments(PROCESSING_STALE_MS);
    if (reclaimed > 0) {
      console.warn(`[EmailDocProcessor] Reclaimed ${reclaimed} document(s) wedged on 'processing' back to 'pending'.`);
    }

    // Task #503 — retention pass: expire parked low-value docs that nobody
    // rescued within the window. Cheap conditional UPDATE, safe every tick.
    try {
      const expired = await storage.expireStaleParkedEmailDocuments(PARKED_RETENTION_MS);
      if (expired > 0) {
        console.log(`[EmailDocProcessor] Auto-expired ${expired} parked low-relevance/unmatched document(s) past the ${Math.round(PARKED_RETENTION_MS / 86_400_000)}-day retention window.`);
      }
    } catch (err) {
      console.error("[EmailDocProcessor] Retention pass failed:", err);
    }

    // Task #550 — purge pass: permanently delete skipped documents older
    // than the operator-configured retention window (default 30 days,
    // 0 = keep forever). Guards live in the storage method (promoted docs
    // and promoted mirrors are never purged); object files are deleted
    // post-commit only when no other row references the same storage key.
    try {
      await purgeExpiredSkippedDocuments();
    } catch (err) {
      console.error("[EmailDocProcessor] Purge pass failed:", err);
    }

    // Inbox v5: emailed documents are no longer analysed on arrival (AI
    // reading happens only when the architect files one). The sweeper only
    // finishes the one-shot inbox clean-up by deleting released objects.
    try {
      await drainInboxCleanupObjects();
    } catch (err) {
      console.error("[EmailDocProcessor] Inbox clean-up object pass failed:", err);
    }
  } catch (err) {
    console.error("[EmailDocProcessor] Sweep failed:", err);
  } finally {
    sweeping = false;
  }
}

// Task #550 — retention window setting for the permanent purge of skipped docs.
export const EMAIL_PURGE_DAYS_KEY = "email_doc_purge_days";
export const EMAIL_PURGE_DAYS_DEFAULT = 30;

// Task #550 — exported for tests.
export async function purgeExpiredSkippedDocuments(): Promise<number> {
  const raw = await storage.getAppSetting(EMAIL_PURGE_DAYS_KEY);
  const days = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : EMAIL_PURGE_DAYS_DEFAULT;
  if (days <= 0) return 0; // auto-purge disabled

  const purged = await storage.purgeExpiredSkippedEmailDocuments(days * 24 * 60 * 60 * 1000);
  if (purged.length === 0) return 0;

  const { deleteDocument } = await import("../storage/object-storage");
  for (const { id, storageKey } of purged) {
    if (!storageKey) continue;
    try {
      if (await storage.isStorageKeyReferencedElsewhere(storageKey, id)) {
        console.log(`[EmailDocProcessor] Purged email doc ${id}; storage key still referenced elsewhere — keeping object`);
      } else {
        await deleteDocument(storageKey);
      }
    } catch (err) {
      console.warn(`[EmailDocProcessor] Failed to delete storage object for purged email doc ${id} (continuing):`, err);
    }
  }
  console.log(`[EmailDocProcessor] Purged ${purged.length} skipped email document(s) past the ${days}-day retention window.`);
  return purged.length;
}

export function startEmailDocumentSweeper(intervalMs: number = SWEEP_INTERVAL_MS): void {
  if (timer) return;
  console.log(`[EmailDocProcessor] Background email-document housekeeping started (every ${Math.round(intervalMs / 1000)}s, intake watermark ${getEmailIntakeCutoff().toISOString()}).`);
  // First sweep shortly after boot so a restart doesn't delay the queue.
  setTimeout(() => void sweepPendingEmailDocuments(), 5_000);
  timer = setInterval(() => void sweepPendingEmailDocuments(), intervalMs);
  timer.unref?.();
}

export function stopEmailDocumentSweeper(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
