import "./_group.css";
import { ChevronRight, ExternalLink, FileText, MessageSquare, Plus, Upload } from "lucide-react";

// Faithful static reproduction of the live DevisMoneySection (04 After signing).
const heading = "text-[11px] font-black uppercase tracking-widest text-foreground";
const row = "flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl border border-[rgba(0,0,0,0.06)] bg-white/30";
const outlineBtn = "inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-neutral-200 bg-white text-[8px] font-bold uppercase tracking-widest";

export function Current() {
  return (
    <div className="min-h-screen p-6" style={{ background: "var(--page-bg)" }}>
      <div className="rounded-2xl border border-neutral-200 bg-[#fbfaf8] p-4 space-y-4">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold">⌄ 04 After signing</span>
          <span className="text-muted-foreground text-[10px]">1 invoice · 0 avenants · Signed commitment</span>
        </div>
        <section className="space-y-4 rounded-2xl border border-[#0B2545]/15 bg-white/60 p-4">
          <div>
            <h4 className="text-[12px] font-black uppercase tracking-tight">Invoices, situations &amp; avenants</h4>
            <p className="text-[10px] text-muted-foreground">Money in and out under this quotation. All quotations together: <u>Invoicing</u>.</p>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h5 className={heading}>Invoices (1)</h5>
              <button className={outlineBtn}><Upload size={12} />Add invoice</button>
            </div>
            <div className={row}>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-sky-50 text-sky-800">Deposit</span>
                <FileText size={12} className="text-muted-foreground" />
                <span className="text-[11px] font-semibold">Facture DV260940</span>
                <span className="text-[10px] text-muted-foreground">25/09/2026</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold">20 902,20 € <span className="text-[9px] text-muted-foreground">TTC</span></span>
                <span className="text-[10px] text-muted-foreground">19 002,00 € HT</span>
                <span className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Approved</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800">Certified in C1</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0B2545]"><FileText size={10} />View PDF</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase"><MessageSquare size={10} />Notes</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0B2545]">Invoicing <ExternalLink size={10} /></span>
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <h5 className={heading}>Situations de travaux (1)</h5>
            <div className="flex justify-end"><button className={outlineBtn}><Upload size={12} />Upload situation</button></div>
            <div className="rounded-xl border border-[rgba(0,0,0,0.06)] bg-white/30 flex items-center gap-2 pr-2">
              <div className="flex-1 flex items-center justify-between p-2">
                <div className="flex items-center gap-2">
                  <ChevronRight size={12} />
                  <span className="text-[11px] font-semibold">Situation nº1</span>
                  <span className="text-[10px] text-muted-foreground">FC261113.pdf</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-semibold">27 015,00 € <span className="text-[9px] text-muted-foreground">HT</span></span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-widest bg-amber-400 text-amber-950">Draft</span>
                </div>
              </div>
              <button className={outlineBtn}><FileText size={12} />View PDF</button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h5 className={heading}>Avenants (0)</h5>
              <button className={outlineBtn}><Plus size={12} />Avenant</button>
            </div>
            <p className="text-[11px] text-muted-foreground text-center py-2">No avenants.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
