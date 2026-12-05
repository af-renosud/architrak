/**
 * "Other actions" for a claim: the exceptions that sit outside the three
 * steps. Each one opens an existing screen or calls an existing endpoint —
 * manual certificate (audited reason), reissue, late invoice association,
 * disputed amount resolution and linking an existing certificate.
 */
import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, FilePlus2, Gavel, Link2, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, projectScopedKey, queryClient } from "@/lib/queryClient";
import { LinkExistingCertificateDialog } from "@/components/factures/LinkExistingCertificateDialog";
import { InvoiceRequestResolutionDialog } from "@/components/factures/InvoiceRequestResolutionDialog";
import { CertificateLateInvoicesSection } from "@/components/certificats/CertificateLateInvoicesSection";
import type { Certificat, Invoice } from "@shared/schema";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";

export type ClaimOtherAction = "manual" | "reissue" | "late_invoice" | "dispute" | "link_existing";

/** Which exception actions apply to this claim right now. */
export function availableOtherActions(ws: ClaimWorkspaceResponse): ClaimOtherAction[] {
  if (ws.project.archived) return [];
  const cert = ws.certificat;
  const out: ClaimOtherAction[] = [];
  if (!cert) out.push("manual");
  if (cert && cert.status !== "draft" && cert.status !== "superseded") out.push("reissue");
  if (cert && cert.status !== "superseded") out.push("late_invoice");
  if (ws.invoice && ws.invoice.status !== "void") out.push("dispute");
  if (!cert && ws.invoice && ws.invoice.status === "approved" && ws.claim?.type !== "deposit") out.push("link_existing");
  return out;
}

export function ClaimOtherActions({ ws, onChanged }: { ws: ClaimWorkspaceResponse; onChanged: () => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);
  const actions = availableOtherActions(ws);
  const projectId = String(ws.project.id);

  const { data: invoices } = useQuery<Invoice[]>({
    queryKey: projectScopedKey(projectId, "invoices"),
    enabled: resolving,
  });
  const fullInvoice = ws.invoice ? invoices?.find((i) => i.id === ws.invoice?.id) ?? null : null;

  const reissue = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/certificats/${ws.certificat?.id}/reissue`)).json() as Promise<Certificat>,
    onSuccess: (draft) => {
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "certificats") });
      queryClient.invalidateQueries({ queryKey: projectScopedKey(projectId, "financial-summary") });
      toast({ title: `Reissued as ${draft.certificateRef}`, description: "A corrected draft was created; the original is superseded." });
      onChanged();
    },
    onError: (err: Error) => toast({ title: "Reissue failed", description: err.message, variant: "destructive" }),
  });

  if (actions.length === 0) return null;
  return (
    <section className="rounded-xl border border-dashed border-border p-3" data-testid="section-claim-other-actions">
      <button type="button" className="flex items-center gap-1 text-[12px] font-semibold text-muted-foreground" onClick={() => setOpen(!open)} data-testid="button-toggle-other-actions">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Other actions
      </button>
      {open && (
        <div className="mt-2 flex flex-wrap gap-2">
          {actions.includes("manual") && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/certificats?projectId=${projectId}&manualDevisId=${ws.devis.id}`} data-testid="link-claim-manual-certificate">
                <FilePlus2 size={12} /> Manual certificate (with reason)
              </Link>
            </Button>
          )}
          {actions.includes("reissue") && (
            <Button variant="outline" size="sm" disabled={reissue.isPending}
              onClick={() => { if (window.confirm(`Reissue ${ws.certificat?.reference ?? "this certificat"}? The original will be marked superseded.`)) reissue.mutate(); }}
              data-testid="button-claim-reissue">
              {reissue.isPending ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Reissue the certificate
            </Button>
          )}
          {actions.includes("late_invoice") && (
            <Button variant="outline" size="sm" onClick={() => setLateOpen(!lateOpen)} data-testid="button-claim-late-invoices">
              <Link2 size={12} /> Late invoices on this certificate
            </Button>
          )}
          {actions.includes("dispute") && (
            <Button variant="outline" size="sm" onClick={() => setResolving(true)} data-testid="button-claim-resolve-dispute">
              <Gavel size={12} /> Resolve a disputed amount
            </Button>
          )}
          {actions.includes("link_existing") && (
            <Button variant="outline" size="sm" onClick={() => setLinking(true)} data-testid="button-claim-link-existing">
              <Link2 size={12} /> Link to an existing certificate
            </Button>
          )}
        </div>
      )}
      {open && lateOpen && ws.certificat && (
        <div className="mt-3"><CertificateLateInvoicesSection certificatId={ws.certificat.id} /></div>
      )}
      {linking && ws.invoice && (
        <LinkExistingCertificateDialog invoiceId={ws.invoice.id} projectId={projectId} onClose={() => { setLinking(false); onChanged(); }} />
      )}
      {resolving && fullInvoice && (
        <InvoiceRequestResolutionDialog invoice={fullInvoice} onClose={() => { setResolving(false); onChanged(); }} />
      )}
    </section>
  );
}
