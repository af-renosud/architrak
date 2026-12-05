import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Amount } from "@/components/ui/amount";
import { claimLink } from "@/components/claims/claim-check-model";
import { PAYMENT_CLAIMS_PATH } from "@/lib/queryClient";
import { DashboardDisclosure, DashboardQueryState } from "@/components/dashboard/DashboardDisclosure";
import type { PaymentClaim, PaymentClaimGroup, PaymentClaimsResponse, PaymentClaimType } from "@shared/payment-claims";

const TYPE_LABEL: Record<PaymentClaimType, string> = {
  deposit: "Deposit",
  progress: "Progress",
  final: "Final",
  supplier: "Supplier",
};

function ClaimRow({ claim }: { claim: PaymentClaim }) {
  const checked = claim.status === "checked";
  return (
    <li className="flex flex-wrap items-start gap-3 py-2.5" data-testid={`row-payment-claim-${claim.key}`}>
      <span
        className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
          checked
            ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
        }`}
        data-testid={`status-payment-claim-${claim.key}`}
      >
        {checked ? "Claim checked" : "To check"}
      </span>
      <div className="min-w-0 flex-1">
        <Link href={claimLink(claim)} className="text-xs font-semibold text-foreground hover:underline" data-testid={`link-payment-claim-${claim.key}`}>
          {claim.documentLabel}
        </Link>
        <p className="text-[11px] text-muted-foreground">
          {TYPE_LABEL[claim.type]} · Devis {claim.devisLabel}
          {claim.dateIssued ? ` · ${new Date(claim.dateIssued).toLocaleDateString("en-GB")}` : ""}
        </p>
        {claim.missing.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {claim.missing.map((m) => (
              <li key={m.code} className="text-[11px] text-amber-800 dark:text-amber-300" data-testid={`missing-${claim.key}-${m.code}`}>
                {m.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      {claim.amountHt != null && (
        <Amount value={Number(claim.amountHt)} denomination="HT" className="shrink-0 text-xs tabular-nums" />
      )}
    </li>
  );
}

function GroupBlock({ group, showProject }: { group: PaymentClaimGroup; showProject: boolean }) {
  const together = group.certifiableTogether.length;
  return (
    <div className="py-3" data-testid={`group-payment-claims-${group.key}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-foreground">
          {group.contractorName}
          {showProject && (
            <Link href={`/projets/${group.projectId}?tab=payments`} className="ml-2 text-[11px] font-normal text-muted-foreground hover:underline">
              {group.projectName}
            </Link>
          )}
        </p>
        {together > 1 && (
          <span className="text-[11px] text-muted-foreground" data-testid={`text-together-${group.key}`}>
            {together} checked claims · one certificate by default
          </span>
        )}
      </div>
      {group.notes.map((note) => (
        <p key={note} className="mt-1 text-[11px] text-muted-foreground">{note}</p>
      ))}
      <ul className="divide-y divide-border">
        {group.claims.map((c) => <ClaimRow key={c.key} claim={c} />)}
      </ul>
    </div>
  );
}

/**
 * "To certify" list: every open request for money in one place.
 * Deposit and progress rows open the claim workspace (check → certificate →
 * issue and send); final and supplier rows keep their existing screens.
 */
export function ToCertifyList({ projectId }: { projectId?: number }) {
  const url = projectId != null ? `${PAYMENT_CLAIMS_PATH}?projectId=${projectId}` : PAYMENT_CLAIMS_PATH;
  // Also refreshed after any successful mutation (see queryClient). Uploads
  // and inbox intake can arrive outside mutations, so refresh on focus and
  // on remount after a short window too.
  const { data, isLoading, error, refetch } = useQuery<PaymentClaimsResponse>({
    queryKey: [url],
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const count = data ? data.totals.toCheck + data.totals.checked : undefined;
  return (
    <DashboardDisclosure
      title="To certify"
      count={count}
      defaultOpen={projectId != null || (count ?? 0) > 0}
      summary={data
        ? `${data.totals.toCheck} to check · ${data.totals.checked} checked`
        : "Payment claims waiting for a certificate"}
      issue={isLoading || error ? <DashboardQueryState loading={isLoading} error={error} retry={refetch} /> : undefined}
    >
      <div data-testid="list-to-certify">
        {data && data.groups.length === 0 && (
          <p className="text-xs text-muted-foreground" data-testid="text-to-certify-empty">Nothing waiting to be certified.</p>
        )}
        {data && data.groups.length > 0 && (
          <div className="divide-y divide-border">
            {data.groups.map((g) => <GroupBlock key={g.key} group={g} showProject={projectId == null} />)}
          </div>
        )}
      </div>
    </DashboardDisclosure>
  );
}
