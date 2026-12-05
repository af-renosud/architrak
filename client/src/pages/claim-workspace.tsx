/**
 * Claim workspace: one request for money, three fixed steps —
 * Check the claim → Check the certificate → Issue and send.
 * See docs/payment-workflow-audit.md.
 */
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Amount } from "@/components/ui/amount";
import { queryClient } from "@/lib/queryClient";
import { parseClaimKey, type ClaimWorkspaceResponse } from "@shared/claim-workspace";
import { ClaimCheckStep, claimWorkspaceKey } from "@/components/claims/ClaimCheckStep";
import { ClaimCertificateStep } from "@/components/claims/ClaimCertificateStep";
import { ClaimSendStep } from "@/components/claims/ClaimSendStep";
import { ClaimOtherActions } from "@/components/claims/ClaimOtherActions";
import { workspaceStep, type ClaimStep } from "@/components/claims/claim-check-model";

const STEPS: Array<{ id: ClaimStep; label: string }> = [
  { id: "check", label: "Check the claim" },
  { id: "certificate", label: "Check the certificate" },
  { id: "send", label: "Issue and send" },
];

export default function ClaimWorkspacePage() {
  const params = useParams<{ key: string }>();
  const key = decodeURIComponent(params.key ?? "");
  const [, navigate] = useLocation();
  const valid = parseClaimKey(key) != null;
  const { data: ws, isLoading, error } = useQuery<ClaimWorkspaceResponse>({
    queryKey: claimWorkspaceKey(key),
    enabled: valid,
  });
  const [step, setStep] = useState<ClaimStep | null>(null);
  const current = ws ? workspaceStep(ws) : "check";
  useEffect(() => { setStep(null); }, [current, key]);
  const shown = step ?? current;
  const refresh = () => queryClient.invalidateQueries({ queryKey: claimWorkspaceKey(key) });
  // Follow the record when its claim key changes (deposit invoice linked,
  // situation given its invoice), so the workspace never strands.
  const canonical = ws?.canonicalKey;
  useEffect(() => {
    if (canonical && canonical !== key) navigate(`/claims/${canonical}`, { replace: true });
  }, [canonical, key, navigate]);

  if (!valid) return <div className="p-6 text-sm">Unknown claim.</div>;
  if (isLoading) return <div className="space-y-3 p-6"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-40 w-full" /></div>;
  if (error || !ws) return <div className="p-6 text-sm text-destructive">{error instanceof Error ? error.message : "Claim not found."}</div>;

  const reached = STEPS.findIndex((s) => s.id === current);
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6" data-testid="page-claim-workspace">
      <div className="space-y-1">
        <Link href={`/projets/${ws.project.id}?tab=payments`} className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:underline">
          <ArrowLeft size={12} /> {ws.project.name}
        </Link>
        <h1 className="text-lg font-semibold text-[#0B2545]" data-testid="text-claim-title">
          {ws.claim?.documentLabel ?? (ws.invoice ? `Facture ${ws.invoice.invoiceNumber}` : ws.situation ? `Situation n°${ws.situation.situationNumber}` : "Deposit")}
        </h1>
        <p className="text-[12px] text-muted-foreground">
          {ws.devis.contractorName} · Devis {ws.devis.label}
          {ws.claim?.amountHt != null && <> · <Amount value={parseFloat(ws.claim.amountHt)} denomination="HT" /></>}
        </p>
      </div>

      <ol className="flex flex-wrap gap-2" data-testid="claim-steps">
        {STEPS.map((s, i) => {
          const done = i < reached;
          const active = s.id === shown;
          const reachable = i <= reached;
          return (
            <li key={s.id}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => setStep(s.id)}
                className={`flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold ${active ? "border-[#0B2545] bg-[#0B2545] text-white" : done ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border text-muted-foreground"} disabled:opacity-50`}
                data-testid={`step-${s.id}`}
                aria-current={active ? "step" : undefined}
              >
                {done ? <Check size={11} /> : <span>{i + 1}</span>} {s.label}
              </button>
            </li>
          );
        })}
      </ol>

      {shown === "check" && (
        <ClaimCheckStep
          ws={ws}
          onChecked={(res) => {
            const next = res.workspace.key !== key ? res.workspace.key : null;
            // A situation checked with its invoice continues as that invoice's claim.
            if (res.invoiceId != null && key.startsWith("situation:")) navigate(`/claims/invoice:${res.invoiceId}`);
            else if (next) navigate(`/claims/${next}`);
            queryClient.setQueryData(claimWorkspaceKey(key), res.workspace);
            refresh();
          }}
        />
      )}
      {shown === "certificate" && <ClaimCertificateStep ws={ws} onCreated={refresh} />}
      {shown === "send" && <ClaimSendStep ws={ws} onSent={refresh} />}
      <ClaimOtherActions ws={ws} onChanged={refresh} />
    </div>
  );
}
