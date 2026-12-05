/**
 * Step 3 of the claim workspace: issue and send in one action. The existing
 * send endpoint seals the certificate (pins the PDF) and emails it; the
 * architect-invoice reminder and every send gate stay as they are.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BadgeCheck, Eye, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BlockedAction, focusActionTarget } from "@/components/ui/blocked-action";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { openPendingTab, showPdfInTab } from "@/lib/pdf-blob-tab";
import { useInvoiceAwareCertificatSend } from "@/hooks/use-invoice-aware-certificat-send";
import { canSendCertificatStatus } from "@/lib/certificat-delivery";
import { ArchitectInvoiceSection } from "@/components/certificats/ArchitectInvoiceSection";
import { CertificatPaymentsSection } from "@/components/certificats/CertificatDetailDialog";
import type { Certificat, Lot } from "@shared/schema";
import type { ClaimWorkspaceResponse } from "@shared/claim-workspace";

function DevisFix({ blocker, projectId, onSaved }: {
  blocker: ClaimWorkspaceResponse["sendBlockers"][number];
  projectId: number;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [english, setEnglish] = useState("");
  const [lotId, setLotId] = useState("");
  const { data: lots = [] } = useQuery<Lot[]>({ queryKey: ["/api/projects", String(projectId), "lots"], enabled: blocker.missingLot });
  const save = useMutation({
    mutationFn: async () => {
      const body: { descriptionUk?: string; lotId?: number } = {};
      if (blocker.missingEnglish) body.descriptionUk = english.trim();
      if (blocker.missingLot) body.lotId = Number(lotId);
      return (await apiRequest("PATCH", `/api/devis/${blocker.devisId}`, body)).json();
    },
    onSuccess: () => { toast({ title: `Devis ${blocker.devisCode} updated` }); onSaved(); },
    onError: (err: Error) => toast({ title: "Devis not updated", description: err.message, variant: "destructive" }),
  });
  const ready = (!blocker.missingEnglish || english.trim().length > 0) && (!blocker.missingLot || lotId !== "");
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/60 p-3" data-testid={`fix-devis-${blocker.devisId}`}>
      <p className="text-[12px] font-semibold">Devis {blocker.devisCode}</p>
      {blocker.missingLot && (
        <label className="block text-[11px]">Lot
          <select className="mt-1 block h-8 w-full rounded-md border border-input bg-background px-2 text-[12px]" value={lotId}
            onChange={(e) => setLotId(e.target.value)} data-testid={`select-fix-lot-${blocker.devisId}`}>
            <option value="">Choose a lot</option>
            {lots.map((l) => <option key={l.id} value={l.id}>{l.lotNumber} · {l.descriptionFr}</option>)}
          </select>
        </label>
      )}
      {blocker.missingEnglish && (
        <label className="block text-[11px]">English works description (shown on the certificate)
          <Textarea rows={2} value={english} onChange={(e) => setEnglish(e.target.value)} className="mt-1 text-[12px]" data-testid={`input-fix-english-${blocker.devisId}`} />
        </label>
      )}
      <div className="flex justify-end">
        <Button size="sm" disabled={!ready || save.isPending} onClick={() => save.mutate()} data-testid={`button-fix-devis-${blocker.devisId}`}>Save</Button>
      </div>
    </div>
  );
}

/** After issue: Issued → Paid, with the payment ledger and one-click email-detected confirmations. */
function IssuedCertificate({ certId, reference, status }: { certId: number; reference: string | null; status: string }) {
  const { data: full } = useQuery<Certificat>({ queryKey: ["/api/certificats", String(certId)] });
  // Either source may refresh first after a payment write; paid is one-way.
  const paid = status === "paid" || full?.status === "paid";
  const stages = [{ id: "issued", label: "Issued" }, { id: "paid", label: "Paid" }];
  return (
    <div className="space-y-3" data-testid="section-claim-sent">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-emerald-700"><BadgeCheck size={14} />Certificat {reference} {status === "superseded" ? "was superseded by a reissue." : paid ? "is paid." : "is issued — payable."}</p>
      {status !== "superseded" && (
        <ol className="flex items-center gap-2 text-[11px] font-semibold" data-testid="claim-payment-stages">
          {stages.map((st, i) => {
            const reached = st.id === "issued" || paid;
            return (
              <li key={st.id} className="flex items-center gap-2">
                {i > 0 && <span className="text-muted-foreground">→</span>}
                <span className={`rounded-full border px-2.5 py-0.5 ${reached ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border text-muted-foreground"}`} data-testid={`stage-${st.id}`}>{st.label}</span>
              </li>
            );
          })}
        </ol>
      )}
      <Button variant="outline" size="sm" asChild>
        <a href={`/api/certificats/${certId}/pdf`} target="_blank" rel="noopener noreferrer">Open the issued PDF</a>
      </Button>
      {full && status !== "superseded" && <CertificatPaymentsSection cert={full} />}
    </div>
  );
}

export function ClaimSendStep({ ws, onSent }: { ws: ClaimWorkspaceResponse; onSent: () => void }) {
  const { toast } = useToast();
  const [previewing, setPreviewing] = useState(false);
  const cert = ws.certificat;
  const send = useInvoiceAwareCertificatSend<unknown, void>({
    target: () => ({ certId: cert?.id ?? 0, projectId: ws.project.id }),
    onSuccess: () => { toast({ title: `Certificat ${cert?.reference ?? ""} issued and sent` }); onSent(); },
    onError: (err) => toast({ title: "Certificate not sent", description: err.message, variant: "destructive" }),
  });
  if (!cert) return <p className="text-[12px] text-muted-foreground">Prepare the certificate first.</p>;

  // Drafts, legacy Ready rows and Sent rows without a delivered email can
  // still be sent (same rule as the certificate dialog); delivered ones cannot.
  const sendable = canSendCertificatStatus(cert.status, cert.delivered);
  const falseSent = cert.status === "sent" && !cert.delivered;
  const preview = async () => {
    const tab = openPendingTab();
    setPreviewing(true);
    try {
      const res = await apiRequest("POST", `/api/certificats/${cert.id}/preview`);
      showPdfInTab(await res.blob(), `Certificat_${cert.reference ?? cert.id}.pdf`, tab);
    } catch (err) {
      tab?.close();
      toast({ title: "Preview unavailable", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally { setPreviewing(false); }
  };

  if (!sendable) return <IssuedCertificate certId={cert.id} reference={cert.reference} status={cert.status} />;

  return (
    <div className="space-y-4" data-testid="section-claim-send">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] font-semibold text-[#0B2545]" data-testid="text-claim-send-state">Certificat {cert.reference} · {falseSent ? "marked sent, not emailed" : "draft"}</p>
        <Button variant="outline" size="sm" disabled={previewing} onClick={preview} data-testid="button-claim-preview-pdf">
          {previewing ? <Loader2 size={12} className="animate-spin" /> : <Eye size={12} />} Preview PDF
        </Button>
      </div>
      {ws.sendBlockers.length > 0 && (
        <section className="space-y-2" data-testid="section-send-blockers">
          <p className="text-[12px] text-amber-800">Before sending, complete these Devis (they appear on the certificate):</p>
          {ws.sendBlockers.map((b) => <DevisFix key={b.devisId} blocker={b} projectId={ws.project.id} onSaved={onSent} />)}
        </section>
      )}
      <ArchitectInvoiceSection certId={cert.id} />
      <div className="flex justify-end">
        <BlockedAction
          actionLabel="Before issuing and sending"
          requirements={[
            ...(ws.project.archived ? [{ id: "archived", kind: "readonly" as const, message: "This project is archived." }] : []),
            ...ws.sendBlockers.map((b) => ({ id: `devis-${b.devisId}`, message: `Complete Devis ${b.devisCode}.`, onResolve: () => focusActionTarget(`[data-testid="fix-devis-${b.devisId}"] select, [data-testid="fix-devis-${b.devisId}"] textarea`), linkLabel: "Fix here" })),
          ]}
          disabled={send.isPending}
          onClick={() => { void send.mutate(); }}
          className="gap-1.5 bg-[#0B2545] text-white hover:bg-[#0B2545]/90"
          data-testid="button-claim-issue-send"
        >
          {send.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          {falseSent ? "Send to the client" : "Issue and send to the client"}
        </BlockedAction>
      </div>
      <p className="text-[10px] text-muted-foreground">Issuing locks the certificate figures and PDF. Corrections afterwards need a reissue.</p>
      {send.confirmationDialog}
    </div>
  );
}
