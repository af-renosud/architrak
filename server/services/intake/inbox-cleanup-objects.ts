import { pool } from "../../db";
import { deleteDocument } from "../../storage/object-storage";

/**
 * Object deletion for the one-shot inbox clean-up migration.
 *
 * The migration deletes database rows only (SQL cannot reach object
 * storage). For each storage key it released, it queues an app_settings row
 * `inbox_cleanup_object:<key>`. This pass re-checks, at deletion time, that
 * no row in ANY table still references the key (every `*storage_key` and
 * `pdf_path` column, including JSON/array lists) and only then deletes the
 * object. A still-referenced key is kept and its queue row dropped.
 */
export const INBOX_CLEANUP_OBJECT_PREFIX = "inbox_cleanup_object:";

interface ReferenceColumn { table_name: string; column_name: string; data_type: string }

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

export async function isStorageKeyReferencedAnywhere(storageKey: string): Promise<boolean> {
  const { rows } = await pool.query<ReferenceColumn>(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND (column_name LIKE $1 OR column_name = $2)`,
    ["%storage_key%", "pdf_path"],
  );
  for (const col of rows) {
    const scalar = col.data_type === "text" || col.data_type === "character varying";
    const predicate = scalar
      ? `${quoteIdent(col.column_name)} = $1`
      : `position($1 in ${quoteIdent(col.column_name)}::text) > 0`;
    const hit = await pool.query(`SELECT 1 FROM public.${quoteIdent(col.table_name)} WHERE ${predicate} LIMIT 1`, [storageKey]);
    if ((hit.rowCount ?? 0) > 0) return true;
  }
  return false;
}

export async function drainInboxCleanupObjects(limit = 20): Promise<number> {
  const { rows } = await pool.query<{ key: string }>(
    "SELECT key FROM app_settings WHERE starts_with(key, $1) ORDER BY key LIMIT $2",
    [INBOX_CLEANUP_OBJECT_PREFIX, limit],
  );
  let deleted = 0;
  for (const { key } of rows) {
    const storageKey = key.slice(INBOX_CLEANUP_OBJECT_PREFIX.length);
    try {
      if (storageKey && !(await isStorageKeyReferencedAnywhere(storageKey))) {
        await deleteDocument(storageKey);
        deleted++;
      }
      await pool.query("DELETE FROM app_settings WHERE key = $1", [key]);
    } catch (err) {
      // Missing objects are already gone; anything else retries next sweep.
      const code = (err as { code?: unknown } | null)?.code;
      if (code === 404) {
        await pool.query("DELETE FROM app_settings WHERE key = $1", [key]);
      } else {
        console.warn("[InboxCleanup] object deletion deferred:", err instanceof Error ? err.message : String(err));
      }
    }
  }
  if (deleted > 0) console.log(`[InboxCleanup] deleted ${deleted} released inbox PDF object(s).`);
  return deleted;
}
