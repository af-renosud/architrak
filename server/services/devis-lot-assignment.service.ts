import { storage } from "../storage";
import { reconcileAdvisories } from "./advisory-reconciler";
import type { ValidatorWarningLike } from "@shared/advisory-codes";
import type { Devis, Lot } from "@shared/schema";

/**
 * Attach a devis to the project lot for a master-list (catalog) code. This is
 * the only way lotId is set: either the architect picks the lot in the
 * "Lot assignment" control, or picks it as the first part of the devis code
 * (CL.1.DUCTED CLIM). Both are explicit human choices of the same catalog
 * lot, so the code's lot also fills the assignment and the architect is not
 * asked twice. Extraction never calls this.
 */
export async function assignDevisToCatalogLot(
  devis: Pick<Devis, "id" | "projectId" | "validationWarnings">,
  catalogCode: string,
): Promise<Lot | undefined> {
  const lot = await storage.ensureProjectLotFromCatalog(devis.projectId, catalogCode);
  if (!lot) return undefined;
  const updates: Record<string, unknown> = { lotId: lot.id };
  // Clear stale "needs new lot" warnings now that a master code is assigned.
  const existingWarnings = (devis.validationWarnings as ValidatorWarningLike[] | null) ?? [];
  const remainingWarnings = existingWarnings.filter((w) => w?.field !== "lotReferences");
  if (remainingWarnings.length !== existingWarnings.length) {
    updates.validationWarnings = remainingWarnings;
  }
  await storage.updateDevis(devis.id, updates);
  try {
    await reconcileAdvisories({ devisId: devis.id }, remainingWarnings);
  } catch (err) {
    console.warn("[Lot assignment] Advisory reconciliation failed:", err);
  }
  return lot;
}
