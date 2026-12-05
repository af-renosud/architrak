import { useMemo } from "react";
import { Link } from "wouter";
import { ArchitectInvoiceBadge } from "@/components/certificats/ArchitectInvoiceSection";
import { useQuery } from "@tanstack/react-query";
import { LuxuryCard } from "@/components/ui/luxury-card";
import { TechnicalLabel } from "@/components/ui/technical-label";
import { Badge } from "@/components/ui/badge";
import { Award, ArrowRight } from "lucide-react";
import { projectScopedKey } from "@/lib/queryClient";
import type { Devis, Invoice } from "@shared/schema";
import {
  canSendCertificat,
  hasCertificatDeliveryEvidence,
  isFalseSentCertificat,
  type CertificatWithDelivery,
} from "@/lib/certificat-delivery";
import { certificatWorkspaceKey } from "@/components/claims/claim-check-model";

/**
 * Per-devis certificat section, rendered below the signature panel so the
 * quotation reads: devis → signature → certificat de paiement.
 *
 * Status only. Claims are checked, certified and sent in the claim workspace
 * (`/claims/<key>`); this panel links there. Certificats are per contractor +
 * project, so the list shows the contractor's live certificats.
 */
const STAGES_SHOWING_PANEL = new Set([
  "approved_for_signing",
  "sent_to_client",
  "client_signed_off",
  "void",
]);

const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  // Old "ready" rows: the separate Ready step is retired, they read as drafts.
  draft: { label: "Draft", className: "bg-muted text-muted-foreground" },
  ready: { label: "Draft", className: "bg-muted text-muted-foreground" },
  sent: { label: "Sent", className: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  paid: { label: "Paid", className: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  superseded: { label: "Superseded", className: "bg-muted text-muted-foreground line-through" },
};

const linkClass =
  "inline-flex h-7 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-[9px] font-bold uppercase tracking-widest hover:bg-accent hover:text-accent-foreground";

function formatEur(value: string): string {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return value;
  return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n);
}

export function CertificatPanel({
  devisId,
  projectId,
}: {
  devisId: number;
  projectId: number | string;
}) {
  const devisQuery = useQuery<Devis>({ queryKey: ["/api/devis", devisId] });
  const d = devisQuery.data;
  const invoicesQuery = useQuery<Invoice[]>({
    queryKey: projectScopedKey(projectId, "invoices"),
    enabled: Boolean(d),
  });
  const linksQuery = useQuery<Array<{ invoiceId: number; certificatId: number }>>({
    queryKey: projectScopedKey(projectId, "certificat-invoice-links"),
    enabled: Boolean(d),
  });
  const certsQuery = useQuery<CertificatWithDelivery[]>({
    queryKey: projectScopedKey(projectId, "certificats"),
    enabled: Boolean(d),
  });

  // Invoices on this devis still waiting for a certificate.
  const openClaims = useMemo(() => {
    const linked = new Set((linksQuery.data ?? []).map((l) => l.invoiceId));
    return (invoicesQuery.data ?? []).filter((invoice) =>
      invoice.devisId === devisId &&
      invoice.contractorId === d?.contractorId &&
      invoice.id !== d?.acompteInvoiceId &&
      ["draft", "pending", "approved"].includes(invoice.status) &&
      !invoice.datePaid &&
      !linked.has(invoice.id),
    );
  }, [invoicesQuery.data, linksQuery.data, devisId, d?.contractorId, d?.acompteInvoiceId]);

  const certs = useMemo<CertificatWithDelivery[]>(() => {
    if (!d || !certsQuery.data) return [];
    return certsQuery.data.filter(
      (c) => c.contractorId === d.contractorId && c.status !== "superseded",
    );
  }, [d, certsQuery.data]);

  if (!d) return null;
  const stage = d.signOffStage as string | null | undefined;
  if (!stage || !STAGES_SHOWING_PANEL.has(stage)) return null;

  const isSignedOff = stage === "client_signed_off";
  const depositPending = isSignedOff && d.acompteState === "pending" && d.acompteInvoiceId == null;
  if (certs.length === 0 && !isSignedOff) return null;

  return (
    <LuxuryCard className="p-3 space-y-2" data-testid={`panel-certificat-${devisId}`}>
      <div className="flex items-center gap-2">
        <Award className="h-4 w-4 text-[#0B2545]" />
        <TechnicalLabel className="text-sm">Certificat de paiement</TechnicalLabel>
      </div>

      {(depositPending || openClaims.length > 0) && (
        <div className="space-y-1.5" data-testid={`claims-to-certify-${devisId}`}>
          {depositPending && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#0B2545]/20 bg-[#0B2545]/5 px-3 py-2">
              <span className="text-[11px] text-foreground">Deposit (acompte) to certify</span>
              <Link href={`/claims/deposit:${devisId}`} className={linkClass} data-testid={`link-devis-claim-deposit-${devisId}`}>
                Open claim <ArrowRight size={11} />
              </Link>
            </div>
          )}
          {openClaims.map((invoice) => (
            <div key={invoice.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#0B2545]/20 bg-[#0B2545]/5 px-3 py-2">
              <span className="text-[11px] text-foreground">
                Facture {invoice.invoiceNumber} · {invoice.status === "approved" ? "to certify" : "to check"}
              </span>
              <Link href={`/claims/invoice:${invoice.id}`} className={linkClass} data-testid={`link-devis-claim-invoice-${invoice.id}`}>
                Open claim <ArrowRight size={11} />
              </Link>
            </div>
          ))}
        </div>
      )}

      {certs.length === 0 ? (
        !depositPending && openClaims.length === 0 && (
          <div
            className="rounded-lg border border-dashed px-3 py-2"
            data-testid={`empty-certificat-${devisId}`}
          >
            <p className="text-[11px] text-muted-foreground">
              No certificat de paiement yet. Contractor invoices appear here, and in To certify, once received.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-1.5">
          {certs.map((cert) => {
            const delivered = hasCertificatDeliveryEvidence(cert);
            const falseSent = isFalseSentCertificat(cert);
            const notEmailed = canSendCertificat(cert);
            const wsKey = certificatWorkspaceKey(cert, linksQuery.data ?? []);
            const badge = STATUS_LABEL[cert.status] ?? {
              label: cert.status,
              className: "bg-muted text-muted-foreground",
            };
            return (
              <div
                key={cert.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2"
                data-testid={`row-devis-certificat-${cert.id}`}
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <ArchitectInvoiceBadge certId={cert.id} />
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[11px] font-semibold text-foreground truncate">
                      {cert.certificateRef}
                    </span>
                    <Badge className={`text-[9px] ${badge.className}`} data-testid={`badge-devis-cert-status-${cert.id}`}>
                      {badge.label}
                    </Badge>
                    {cert.isSolde && (
                      <Badge variant="outline" className="text-[9px]">Solde</Badge>
                    )}
                    {falseSent && (
                      <Badge
                        className="text-[9px] bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                        data-testid={`badge-devis-cert-not-emailed-${cert.id}`}
                      >
                        Not emailed
                      </Badge>
                    )}
                  </div>
                  {delivered && (
                    <span
                      className="text-[9px] text-muted-foreground"
                      data-testid={`text-devis-cert-sent-info-${cert.id}`}
                    >
                      Envoyé à {cert.sentToEmail} le {new Date(cert.sentAt!).toLocaleDateString("fr-FR")}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-semibold text-foreground whitespace-nowrap">
                    {formatEur(cert.netToPayTtc)} <span className="text-[9px] text-muted-foreground font-normal">TTC</span>
                  </span>
                  <Link
                    href={wsKey ? `/claims/${wsKey}` : `/certificats?projectId=${projectId}&certificatId=${cert.id}`}
                    className={linkClass}
                    data-testid={`link-devis-cert-open-${cert.id}`}
                  >
                    {notEmailed ? "Open to send" : "Open"} <ArrowRight size={11} />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </LuxuryCard>
  );
}
