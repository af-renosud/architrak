import type { CertificatDeductionExplanation } from "@shared/certificat-preview";
import { Amount } from "@/components/ui/amount";

type AcompteRecovery = NonNullable<CertificatDeductionExplanation["acompteRecovery"]>;

/**
 * Explains how the deposit recovery line on a certificate preview was
 * computed, so the operator can check it against the contractor's own
 * situation before creating the certificate.
 */
export function AcompteRecoveryNote({ recovery }: { recovery: AcompteRecovery | null | undefined }) {
  if (!recovery || !(parseFloat(recovery.paidAcompteHt) > 0)) return null;
  const paid = <Amount value={parseFloat(recovery.paidAcompteHt)} denomination="HT" />;
  const total = recovery.contractTotalHt != null
    ? <Amount value={parseFloat(recovery.contractTotalHt)} denomination="HT" />
    : null;
  const totalSource = recovery.contractTotalSource === "marche" ? "Marché total" : "signed Devis total";

  let rule;
  if (recovery.rule === "progress" && recovery.progressPercent != null) {
    rule = (
      <>
        Deposit recovered in proportion to progress: {recovery.progressPercent.replace(".", ",")} % of the deposit paid ({paid}),
        progress measured against the {totalSource}{total ? <> ({total})</> : null}.
      </>
    );
  } else if (recovery.rule === "percent") {
    rule = <>Deposit ({paid}) recovered by a fixed percentage on each certificat, as set on the Marché.</>;
  } else if (recovery.rule === "progress_threshold") {
    rule = <>Deposit ({paid}) recovered in full once the progress threshold set on the Marché is reached.</>;
  } else {
    rule = <>Deposit ({paid}) recovered in full as soon as possible{total == null ? ", because no contract total is known" : ""}.</>;
  }

  return (
    <p className="text-[10px] text-muted-foreground pb-1 leading-snug" data-testid="text-preview-acompte-recovery">
      {rule}{" "}
      {recovery.ruleSource === "default"
        ? "Default rule; to use another rule, set it on this contractor's Marché."
        : "Rule set on this contractor's Marché."}
    </p>
  );
}
