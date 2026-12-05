/**
 * Step 2 of the claim workspace: the server-computed certificate preview.
 * Checked claims from the same contractor go on one certificate by default;
 * the architect can untick claims to split. Nothing is computed here.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Award, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Amount } from "@/components/ui/amount";
import { BlockedAction } from "@/components/ui/blocked-action";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { AcompteRecoveryNote } from "@/components/certificats/AcompteRecoveryNote";
import type { CertificatDeductionExplanation } from "@shared/certificat-preview";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";

interface Preview {
  issueDate: string;
  nextRef: string;
  derivation: {
    certificateTrack: string;
    periodClaimHt: number;
    totalWorksHt: string;
    previousPayments: string;
    priorCertificateRef: string | null;
    invoices?: Array<{ invoiceId: number; invoiceNumber: string; periodClaimHt: number }>;
  };
  deductions: {
    retenueGarantie: string;
    periodProrataDeduction: string;
    periodAcompteRecoupment: string;
    tvaRatePercent: string;
    tvaAutoliquidation: boolean;
    netToPayHt: string;
    tvaAmount: string;
    netToPayTtc: string;
  };
  acompteRecovery?: CertificatDeductionExplanation["acompteRecovery"] | null;
}

function invoiceIdOf(key: string): number | null {
  const m = /^invoice:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** Claims that can share this claim's certificate (always including this one). */
export function groupedClaimKeys(ws: ClaimWorkspaceResponse): string[] {
  const together = ws.group?.certifiableTogether ?? [];
  return together.includes(ws.key) ? together : [ws.key, ...together];
}

function Row({ label, value, bold, testId }: { label: string; value: ReactNode; bold?: boolean; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border/40 py-1.5 last:border-0">
      <span className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className={`text-[13px] tabular-nums ${bold ? "font-bold text-[#0B2545]" : ""}`} data-testid={testId}>{value}</span>
    </div>
  );
}

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.code === "BANKING_DETAILS_MISSING") {
    return "The contractor's bank details are missing. Add them in ArchiDoc and let the sync finish.";
  }
  return err instanceof Error ? err.message : "Something went wrong.";
}

function ProgressCertificate({ ws, onCreated }: { ws: ClaimWorkspaceResponse; onCreated: () => void }) {
  const { toast } = useToast();
  const candidates = groupedClaimKeys(ws).filter((k) => invoiceIdOf(k) != null);
  const [selected, setSelected] = useState<Set<string>>(new Set(candidates));
  const invoiceIds = candidates.filter((k) => selected.has(k)).map((k) => invoiceIdOf(k) as number);
  const labelOf = (key: string) => ws.group?.claims.find((c) => c.key === key)?.documentLabel ?? key;

  const preview = useQuery<Preview>({
    queryKey: ["claim-certificate-preview", ws.project.id, invoiceIds.join(",")],
    enabled: invoiceIds.length > 0,
    queryFn: async () => (await apiRequest("POST", `/api/projects/${ws.project.id}/certificats/from-invoices/preview`, { invoiceIds })).json(),
  });

  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/projects/${ws.project.id}/certificats/from-invoices`, {
      invoiceIds, issueDate: preview.data?.issueDate,
    })).json() as Promise<{ certificateRef: string }>,
    onSuccess: (cert) => {
      toast({ title: `Certificat ${cert.certificateRef} prepared`, description: "Check it, then issue and send." });
      onCreated();
    },
    onError: (err) => toast({ title: "Certificate not created", description: errorText(err), variant: "destructive" }),
  });

  const p = preview.data;
  return (
    <div className="space-y-3">
      {candidates.length > 1 && (
        <section className="rounded-xl border border-border p-3" data-testid="section-certificate-grouping">
          <p className="mb-1 text-[12px] font-semibold">One certificate for {ws.devis.contractorName}. Untick a claim to certify it separately.</p>
          {candidates.map((key) => (
            <label key={key} className="flex items-center gap-2 py-0.5 text-[12px]">
              <Checkbox
                checked={selected.has(key)}
                disabled={key === ws.key}
                onCheckedChange={(v) => {
                  const next = new Set(selected);
                  if (v === true) next.add(key); else next.delete(key);
                  setSelected(next);
                }}
                data-testid={`checkbox-group-claim-${key}`}
              />
              {labelOf(key)}{key === ws.key ? " (this claim)" : ""}
            </label>
          ))}
        </section>
      )}
      {preview.isLoading ? (
        <div className="space-y-2"><Skeleton className="h-6 w-full" /><Skeleton className="h-6 w-2/3" /></div>
      ) : preview.error ? (
        <p className="flex items-start gap-2 text-[12px] text-destructive" data-testid="text-claim-preview-error">
          <AlertTriangle size={13} className="mt-0.5" />{errorText(preview.error)}
        </p>
      ) : p ? (
        <div className="space-y-3" data-testid="section-certificate-preview">
          <div className="rounded-lg bg-muted/40 px-3 py-2">
            <Row label="Référence" value={p.nextRef} testId="text-claim-preview-ref" />
            {(p.derivation.invoices ?? []).map((r) => (
              <Row key={r.invoiceId} label={`Facture ${r.invoiceNumber}`} value={<Amount value={r.periodClaimHt} denomination="HT" />} />
            ))}
            <Row label="Montant réclamé (période)" value={<Amount value={p.derivation.periodClaimHt} denomination="HT" />} bold />
          </div>
          <div className="rounded-lg border border-border/60 px-3 py-2">
            <Row label="Travaux cumulés HT" value={<Amount value={parseFloat(p.derivation.totalWorksHt)} denomination="HT" />} />
            <Row label={p.derivation.priorCertificateRef ? `Paiements antérieurs (après ${p.derivation.priorCertificateRef})` : "Paiements antérieurs"}
              value={<Amount value={parseFloat(p.derivation.previousPayments)} denomination="HT" />} />
            <Row label="Retenue de garantie (cumul)" value={<Amount value={parseFloat(p.deductions.retenueGarantie)} denomination="HT" />} />
            <Row label="Compte prorata (période)" value={<Amount value={parseFloat(p.deductions.periodProrataDeduction)} denomination="HT" />} />
            {parseFloat(p.deductions.periodAcompteRecoupment) > 0 && (
              <>
                <Row label="Récupération acompte (période)" value={<>− <Amount value={parseFloat(p.deductions.periodAcompteRecoupment)} denomination="HT" /></>} />
                <AcompteRecoveryNote recovery={p.acompteRecovery} />
              </>
            )}
            <Row label="Net à payer HT" value={<Amount value={parseFloat(p.deductions.netToPayHt)} denomination="HT" />} bold testId="text-claim-preview-net-ht" />
            <Row label={p.deductions.tvaAutoliquidation ? "TVA (autoliquidation)" : `TVA (${p.deductions.tvaRatePercent} %)`}
              value={<Amount value={parseFloat(p.deductions.tvaAmount)} denomination="TVA" />} />
            <Row label="Net à payer TTC" value={<Amount value={parseFloat(p.deductions.netToPayTtc)} denomination="TTC" />} bold testId="text-claim-preview-net-ttc" />
          </div>
        </div>
      ) : null}
      <div className="flex justify-end">
        <BlockedAction
          actionLabel="Before preparing the certificate"
          requirements={[
            ...(ws.project.archived ? [{ id: "archived", kind: "readonly" as const, message: "This project is archived." }] : []),
            ...(!p ? [{ id: "preview", kind: preview.error ? "technical" as const : "waiting" as const, message: preview.error ? "The preview could not be computed." : "Computing the preview.", onResolve: () => { void preview.refetch(); }, linkLabel: "Retry" }] : []),
          ]}
          disabled={create.isPending}
          onClick={() => create.mutate()}
          className="gap-1.5 bg-[#0B2545] text-white hover:bg-[#0B2545]/90"
          data-testid="button-claim-prepare-certificate"
        >
          {create.isPending ? <Loader2 size={14} className="animate-spin" /> : <Award size={14} />}
          {invoiceIds.length > 1 ? `Prepare one certificate for ${invoiceIds.length} claims` : "Prepare the certificate"}
        </BlockedAction>
      </div>
    </div>
  );
}

function DepositCertificate({ ws, onCreated }: { ws: ClaimWorkspaceResponse; onCreated: () => void }) {
  const { toast } = useToast();
  const create = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/devis/${ws.devis.id}/acompte/generate-certificat`, {})).json() as Promise<{ certificateRef?: string }>,
    onSuccess: (cert) => {
      toast({ title: `Deposit certificat ${cert.certificateRef ?? ""} prepared`, description: "Check it, then issue and send." });
      onCreated();
    },
    onError: (err) => toast({ title: "Certificate not created", description: errorText(err), variant: "destructive" }),
  });
  // The deposit generator certifies the Devis's linked deposit invoice, so a
  // claim read from an invoice must be that invoice before generating.
  const link = ws.depositLink;
  const linkInvoice = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/devis/${ws.devis.id}/acompte/link-invoice`, { invoiceId: ws.invoice?.id })).json(),
    onSuccess: () => { toast({ title: "Linked as the deposit invoice" }); onCreated(); },
    onError: (err) => toast({ title: "Invoice not linked", description: errorText(err), variant: "destructive" }),
  });
  const linkRequirements = link?.status === "can_link"
    ? [{ id: "link", message: "Link this invoice as the Devis deposit invoice first.", onResolve: () => linkInvoice.mutate(), linkLabel: "Link it" }]
    : link?.status === "other_linked"
      ? [{ id: "other", kind: "readonly" as const, message: "Another invoice is already linked as this Devis's deposit invoice. Resolve it on the Devis.", href: `/projets/${ws.project.id}?tab=devis&devis=${ws.devis.id}`, linkLabel: "Open the Devis" }]
      : [];
  return (
    <div className="space-y-3" data-testid="section-deposit-certificate">
      {link?.status === "can_link" && ws.invoice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[12px]" data-testid="section-deposit-link">
          <span>Facture {ws.invoice.invoiceNumber} is not yet linked as the deposit invoice of Devis {ws.devis.label}. The deposit certificate certifies the linked invoice.</span>
          <Button size="sm" disabled={linkInvoice.isPending} onClick={() => linkInvoice.mutate()} data-testid="button-claim-link-deposit-invoice">
            {linkInvoice.isPending ? <Loader2 size={12} className="animate-spin" /> : null} Link as deposit invoice
          </Button>
        </div>
      )}
      {link?.status === "other_linked" && (
        <p className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-[12px] text-rose-900" data-testid="text-deposit-other-linked">
          Another invoice is already linked as this Devis's deposit invoice, so this invoice cannot be certified as the deposit here.
        </p>
      )}
      <p className="text-[12px]">
        Deposit certificate for Devis {ws.devis.label}
        {ws.claim?.amountHt != null && <> · <Amount value={parseFloat(ws.claim.amountHt)} denomination="HT" /></>}.
        The figures come from the deposit set on the Devis{ws.invoice ? " and its deposit invoice" : ""}.
      </p>
      <div className="flex justify-end">
        <BlockedAction
          actionLabel="Before preparing the deposit certificate"
          requirements={[
            ...(ws.project.archived ? [{ id: "archived", kind: "readonly" as const, message: "This project is archived." }] : []),
            ...linkRequirements,
          ]}
          disabled={create.isPending}
          onClick={() => create.mutate()}
          className="gap-1.5 bg-[#0B2545] text-white hover:bg-[#0B2545]/90"
          data-testid="button-claim-prepare-deposit-certificate"
        >
          {create.isPending ? <Loader2 size={14} className="animate-spin" /> : <Award size={14} />}
          Prepare the deposit certificate
        </BlockedAction>
      </div>
    </div>
  );
}

export function ClaimCertificateStep({ ws, onCreated }: { ws: ClaimWorkspaceResponse; onCreated: () => void }) {
  if (ws.claim?.status !== "checked") {
    return <p className="text-[12px] text-muted-foreground" data-testid="text-certificate-step-locked">Check the claim first.</p>;
  }
  if (ws.claim.missing.length > 0) {
    return (
      <ul className="space-y-1" data-testid="list-certificate-blockers">
        {ws.claim.missing.map((m) => <li key={m.code} className="text-[12px] text-amber-800">{m.message}</li>)}
      </ul>
    );
  }
  return ws.claim.type === "deposit"
    ? <DepositCertificate ws={ws} onCreated={onCreated} />
    : <ProgressCertificate ws={ws} onCreated={onCreated} />;
}
