/**
 * Dependency-audit policy for the pre-publish check: any high or critical
 * finding blocks. No risk-acceptance exceptions are currently in force; if
 * one is ever needed, make it advisory-specific and time-boxed.
 */
type Finding = { severity: string };
type AuditReport = {
  error?: unknown;
  metadata?: { vulnerabilities?: { high?: number; critical?: number } };
  vulnerabilities?: Record<string, Finding>;
};

export function assessAudit(report: AuditReport): { blocking: string[] } {
  if (report.error || !report.metadata?.vulnerabilities || !report.vulnerabilities) {
    throw new Error("Missing or invalid npm audit report");
  }
  const blocking = Object.entries(report.vulnerabilities)
    .filter(([, finding]) => ["high", "critical"].includes(finding.severity))
    .map(([name]) => name);
  const count = (report.metadata.vulnerabilities.high ?? 0) + (report.metadata.vulnerabilities.critical ?? 0);
  if (count !== blocking.length) throw new Error("Audit finding counts disagree");
  return { blocking };
}
