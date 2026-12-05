import type { Certificat } from "@shared/schema";

export type CertificatWithDelivery = Certificat & {
  sentAt?: string | null;
  sentToEmail?: string | null;
  supplierPresentation?: {
    supplier: { name: string };
  } | null;
};

export function hasCertificatDeliveryEvidence(
  cert: Pick<CertificatWithDelivery, "sentAt" | "sentToEmail">,
): boolean {
  return Boolean(cert.sentAt && cert.sentToEmail);
}

export function isFalseSentCertificat(
  cert: Pick<CertificatWithDelivery, "status" | "sentAt" | "sentToEmail">,
): boolean {
  return cert.status === "sent" && !hasCertificatDeliveryEvidence(cert);
}

/**
 * The separate "Ready" step is retired: a draft is issued and sent in one
 * action (the server seals it). Legacy "ready" rows stay sendable.
 */
export function canSendCertificat(
  cert: Pick<CertificatWithDelivery, "status" | "sentAt" | "sentToEmail">,
): boolean {
  return canSendCertificatStatus(cert.status, hasCertificatDeliveryEvidence(cert));
}

/** Same rule when only a delivered flag is known (claim workspace). */
export function canSendCertificatStatus(status: string, delivered: boolean): boolean {
  return !delivered && (status === "draft" || status === "ready" || status === "sent");
}
/**
 * The separate "Ready" step is retired: drafts are issued and sent directly.
 * Older certificats still stored as "ready" read as Draft everywhere.
 */
export function certificatDisplayStatus(status: string): string {
  return status === "ready" ? "draft" : status;
}
