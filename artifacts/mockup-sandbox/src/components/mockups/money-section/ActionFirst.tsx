import { useState } from "react";
import { ArrowRight, ArrowUpRight, Check, CheckCheck, ChevronDown, ChevronUp, ClipboardList, FilePlus2, FileText, Flag, MessageSquare, Plus, Upload, X } from "lucide-react";
import "./_group.css";
import { AVENANTS, INVOICES, QUOTATION, SITUATION_LINES, SITUATIONS } from "./_data";

const quietButton = "inline-flex items-center justify-center gap-2 rounded-lg border border-[#0B2545]/20 bg-[#fffefa] px-3 py-2 text-[12px] font-medium text-[#0B2545] transition-colors hover:bg-[#edf0f3]";

export function ActionFirst() {
  const [expanded, setExpanded] = useState(true);
  const [dialog, setDialog] = useState<{ type: string; name: string } | null>(null);
  const [note, setNote] = useState("");
  const [savedNotes, setSavedNotes] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const situation = SITUATIONS[0];
  const pending = INVOICES.filter(invoice => invoice.status !== "Approved");
  const filed = INVOICES.filter(invoice => invoice.status === "Approved");
  const open = (type: string, name: string) => { setDialog({ type, name }); setNote(savedNotes[name] || ""); };

  function invoiceCard(invoice: typeof INVOICES[number]) {
    const approved = invoice.status === "Approved";
    return <article key={invoice.id} className="overflow-hidden rounded-xl border border-[#0B2545]/20 bg-[#fffefa]">
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <button aria-label={`View invoice ${invoice.number}`} onClick={() => open("pdf", `Invoice ${invoice.number}`)} className="flex min-w-[220px] flex-1 items-center gap-3 text-left group">
          <span className="flex h-11 w-10 shrink-0 items-center justify-center rounded-lg bg-[#eaf0f5] text-[#0B2545]"><FileText size={21} strokeWidth={1.5} /></span>
          <span><span className="mb-1 block text-[11px] font-semibold text-[#687786]">{invoice.kind} · {invoice.date}</span><span className="text-[15px] font-semibold group-hover:underline">{invoice.number}</span></span>
        </button>
        <div className="min-w-[135px] text-right tabular-nums"><div className="text-[18px] font-semibold tracking-tight">{invoice.ttc} <span className="text-[10px] font-medium text-[#677381]">TTC</span></div><div className="mt-1 text-[12px] text-[#677381]">{invoice.ht} HT</div></div>
        <div className="min-w-[142px] border-l border-[#0B2545]/10 pl-5 text-[12px]">
          <span className={`flex items-center gap-1.5 font-medium ${approved ? "text-[#39705e]" : "text-[#956521]"}`}>{approved ? <Check size={14} /> : <span className="h-1.5 w-1.5 rounded-full bg-[#b18135]" />}{invoice.status}</span>
          <span className="mt-1.5 block text-[#6a7580]">{invoice.certified ? `Certified in ${invoice.certified}` : "Not yet certified"}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#0B2545]/10 bg-[#f7f7f3] px-5 py-2.5 text-[12px] font-medium">
        <button onClick={() => open("pdf", `Invoice ${invoice.number}`)} className="flex items-center gap-2 hover:underline"><FileText size={14} />View PDF</button>
        <div className="flex items-center gap-6"><button onClick={() => open("notes", invoice.number)} className="flex items-center gap-1.5 hover:underline"><MessageSquare size={14} />Notes ({invoice.notes + (savedNotes[invoice.number] ? 1 : 0)})</button><button onClick={() => open("invoicing", invoice.number)} className="flex items-center gap-1.5 hover:underline">Project Invoicing <ArrowUpRight size={14} /></button></div>
      </div>
    </article>;
  }

  return <main className="min-h-[100dvh] bg-[#f3f2ee] px-4 py-6 text-[#0B2545] sm:px-8" style={{ fontFamily: "'Inter', sans-serif" }}>
    <div className="mx-auto max-w-[1050px]">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#0B2545]/15 pb-4">
        <div className="flex items-center gap-3"><span className="text-[12px] font-medium text-[#82909c]">04</span><h1 className="text-[20px] font-semibold tracking-tight">After signing</h1><span className="rounded-md bg-[#e8ece5] px-2 py-1 text-[10px] font-medium text-[#4d6857]">Signed Devis</span></div>
        <div className="text-right text-[11px] leading-relaxed text-[#73808b]"><span className="font-medium text-[#0B2545]">{QUOTATION.contractor}</span><br />Devis {QUOTATION.code}</div>
      </header>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4"><div><div className="mb-1 flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#ba8136]" /><h2 className="text-[18px] font-semibold tracking-tight">Needs your review</h2><span className="rounded-full bg-[#eadcc3] px-2 py-0.5 text-[11px] font-semibold">2</span></div><p className="text-[12px] text-[#727c84]">Start here. Review the work, then approve the invoice.</p></div></div>

        <article className="overflow-hidden rounded-xl border border-[#bfa16f] bg-[#fffdfa] shadow-[0_3px_12px_rgba(67,52,28,0.04)]">
          <div className="flex flex-wrap items-center justify-between gap-5 border-l-[4px] border-[#ba8136] px-5 py-5">
            <div className="flex items-start gap-3"><span className="mt-1 flex h-11 w-11 items-center justify-center rounded-lg bg-[#f3e9d6] text-[#8e6426]"><ClipboardList size={24} strokeWidth={1.5} /></span><div><div className="mb-1 flex items-center gap-2 text-[11px]"><span className="font-medium text-[#7c6f5b]">Situations de travaux</span><span className="rounded bg-[#f1dfba] px-1.5 py-0.5 font-semibold text-[#805a1d]">{situation.status}</span></div><h3 className="text-[21px] font-semibold tracking-tight">Situation n°{situation.number}</h3><p className="mt-1 text-[12px] text-[#76808a]">{situation.file} <span className="mx-1 text-[#c1c5c7]">/</span> {situation.linesToReview} lines · <span className="text-[#956521]">{situation.flagged} flagged</span></p></div></div>
            <div className="flex flex-wrap items-center gap-6"><div className="text-right tabular-nums"><div className="text-[23px] font-semibold tracking-tight">{situation.netHt}</div><span className="text-[11px] text-[#76808a]">Net HT</span></div><button onClick={() => { setExpanded(true); setReviewing(!reviewing); }} className="inline-flex items-center gap-3 rounded-lg bg-[#0B2545] px-4 py-3 text-[12px] font-semibold text-[#fffefa] hover:bg-[#183a60]">{reviewing ? "Review in progress" : "Review situation n°1"}<ArrowRight size={16} /></button></div>
          </div>
          <div className="flex items-center justify-between border-y border-[#bfa16f]/25 bg-[#f8f3e9] px-5 py-2.5">
            <button onClick={() => setExpanded(!expanded)} className="flex items-center gap-2 text-[12px] font-medium">{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}{expanded ? "Hide line-by-line review" : "Show line-by-line review"}</button>
            <button onClick={() => open("pdf", situation.file)} className="flex items-center gap-2 text-[12px] font-medium hover:underline"><FileText size={14} />View PDF</button>
          </div>
          {expanded && <div className="px-5 pb-3 pt-1"><div className="overflow-x-auto"><table className="w-full min-w-[650px] border-collapse text-[12px]"><thead><tr className="border-b border-[#0B2545]/10 text-[10px] text-[#7c858b]"><th className="py-3 pr-3 text-left font-medium">#</th><th className="py-3 text-left font-medium">Description</th><th className="px-3 text-right font-medium">Total HT</th><th className="px-3 text-right font-medium">Prev.</th><th className="px-3 text-right font-medium">Claimed</th><th className="pl-3 text-right font-medium">Approved</th></tr></thead><tbody>{SITUATION_LINES.slice(0, reviewing ? 8 : 6).map(line => <tr key={line.n} className="border-b border-[#0B2545]/[0.06] last:border-0"><td className="py-3 pr-3 text-[10px] text-[#85909b]">{line.n}</td><td className="py-3 pr-3 text-[11px] leading-snug">{line.desc}{line.flag && <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#f6e6cc] px-1.5 py-0.5 text-[9px] font-semibold text-[#956521]"><Flag size={9} />Saut</span>}</td><td className="whitespace-nowrap px-3 text-right text-[11px] tabular-nums">{line.totalHt}</td><td className="px-3 text-right text-[#85909b]">{line.prev}%</td><td className="px-3 text-right tabular-nums">{line.claimed === null ? "—" : `${line.claimed}%`}</td><td className="pl-3 text-right">{reviewing ? <input aria-label={`Approved percentage line ${line.n}`} type="number" min={0} max={100} defaultValue={line.approved} className="w-14 rounded border border-[#0B2545]/20 p-1 text-right" /> : <span className="text-[#617268]">{line.approved}%</span>}</td></tr>)}</tbody></table></div><div className="mt-2 flex items-center justify-between text-[10px] text-[#85909b]"><span>{reviewing ? "Sample review · changes stay in this preview" : "Showing 6 of 18 lines · open review to continue"}</span><span className="flex items-center gap-1"><Flag size={10} />Saut = progress jump</span></div></div>}
        </article>
        <div className="mb-2 mt-5 flex items-center justify-between"><h3 className="text-[12px] font-semibold text-[#6d7781]">Invoices <span className="font-normal">· awaiting approval</span></h3><span className="text-[11px] text-[#8a9298]">Review after the Situation</span></div>
        {pending.map(invoiceCard)}
      </section>

      <section className="mt-7 border-t border-[#0B2545]/15 pt-5">
        <div className="mb-4 flex items-center justify-between"><div className="flex items-center gap-2"><CheckCheck size={19} className="text-[#68816f]" /><h2 className="text-[18px] font-semibold tracking-tight">Filed</h2><span className="text-[12px] text-[#86918b]">{filed.length} document</span></div><span className="text-[11px] text-[#7d878d]">Nothing to do here</span></div>
        <h3 className="mb-2 text-[12px] font-semibold text-[#6d7781]">Invoices</h3>
        {filed.map(invoiceCard)}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#0B2545]/20 px-5 py-4"><div className="flex items-center gap-3"><FilePlus2 size={20} className="text-[#8c969d]" /><div><h3 className="text-[13px] font-medium">Avenants <span className="ml-1 text-[#879198]">({AVENANTS.length})</span></h3><p className="mt-0.5 text-[11px] text-[#7d878d]">No variations to this Devis. PV and MV will appear here.</p></div></div><button onClick={() => open("add", "Add avenant")} className={quietButton}><Plus size={14} />Add avenant</button></div>
      </section>
      <footer className="mt-5 flex flex-wrap items-center justify-between gap-3 pb-2"><p className="text-[11px] text-[#7d878d]">Add a document to this Devis</p><div className="flex gap-2"><button onClick={() => open("add", "Add invoice")} className={quietButton}><Plus size={14} />Add invoice</button><button onClick={() => open("add", "Upload situation")} className={quietButton}><Upload size={14} />Upload situation</button></div></footer>
      {notice && <div role="status" className="mt-3 flex justify-between rounded-lg bg-[#e7eee7] p-3 text-[12px]">{notice}<button aria-label="Dismiss message" onClick={() => setNotice("")}><X size={14} /></button></div>}
    </div>
    {dialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B2545]/30 p-5" onClick={() => setDialog(null)}><section role="dialog" aria-modal="true" aria-label={dialog.name} onClick={event => event.stopPropagation()} className={`max-h-[90dvh] w-full overflow-auto rounded-xl border border-[#0B2545]/20 bg-[#f7f6f2] shadow-xl ${dialog.type === "pdf" ? "max-w-[650px]" : "max-w-[460px]"}`}>
      <header className="flex items-center justify-between border-b border-[#0B2545]/15 p-4"><h2 className="text-[15px] font-semibold">{dialog.type === "notes" ? `Notes · ${dialog.name}` : dialog.name}</h2><button onClick={() => setDialog(null)} aria-label="Close dialog"><X size={19} /></button></header>
      {dialog.type === "pdf" ? <div className="p-6"><div className="mb-4 flex justify-between text-[11px] text-[#7d878d]"><span>PDF preview · sample document</span><span>Page 1 of 1</span></div><div className="min-h-[450px] border border-[#0B2545]/10 bg-[#fffefa] p-9"><div className="text-[18px] font-semibold">{QUOTATION.contractor}</div><p className="mt-2 text-[12px] text-[#7d878d]">Devis {QUOTATION.code}</p><h3 className="mb-8 mt-12 text-[24px] font-semibold">{dialog.name}</h3>{SITUATION_LINES.slice(0, 6).map(line => <div key={line.n} className="flex justify-between gap-4 border-b border-[#0B2545]/10 py-3 text-[10px]"><span>{line.desc}</span><span className="shrink-0">{line.totalHt}</span></div>)}<p className="mt-8 text-[10px] text-[#7d878d]">Illustrative PDF only. Original source is not attached to this mockup.</p></div></div> : dialog.type === "notes" ? <div className="space-y-4 p-5"><p className="text-[12px] text-[#7d878d]">Keep a note with this invoice.</p><textarea aria-label="Invoice note" value={note} onChange={event => setNote(event.target.value)} className="min-h-28 w-full rounded-lg border border-[#0B2545]/20 bg-[#fffefa] p-3 text-[13px]" placeholder="Write a note…" /><button onClick={() => { setSavedNotes({ ...savedNotes, [dialog.name]: note }); setDialog(null); }} className={quietButton}>Save note</button></div> : dialog.type === "add" ? <div className="space-y-4 p-5"><p className="text-[12px] text-[#7d878d]">Attach a document to Devis {QUOTATION.code}.</p><input aria-label="Choose PDF" type="file" accept=".pdf" className="w-full text-[12px]" /><p className="text-[11px] text-[#7d878d]">Preview only · no documents will be uploaded.</p><button onClick={() => { setNotice("Document upload demonstrated. No project records were changed."); setDialog(null); }} className={quietButton}>Done</button></div> : <div className="space-y-4 p-5"><p className="text-[13px]">Project Invoicing · {dialog.name}</p><p className="text-[12px] leading-relaxed text-[#7d878d]">This invoice is linked to Devis {QUOTATION.code}. In the live app, this action opens the invoice in project Invoicing.</p><button onClick={() => setDialog(null)} className={quietButton}>Back to Devis</button></div>}
    </section></div>}
  </main>;
}
