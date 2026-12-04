import "./_group.css";
import { useState } from "react";
import { AlertTriangle, ArrowDownToLine, ArrowUpRight, BadgeCheck, Check, ChevronDown, ChevronUp, FileCheck2, FilePlus2, FileText, Layers3, MessageSquare, Plus, Upload, X } from "lucide-react";
import { AVENANTS, INVOICES, QUOTATION, SITUATIONS, SITUATION_LINES } from "./_data";

const secondary = "inline-flex items-center justify-center gap-2 rounded-lg border border-[#d6dce1] bg-white px-3 py-2 text-[12px] font-medium text-[#0B2545] transition-colors hover:bg-[#eef2f5]";
const primary = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B2545] px-4 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#193d65]";

export function DocumentCards() {
  const [expanded, setExpanded] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [savedNote, setSavedNote] = useState("");
  const [notice, setNotice] = useState("");
  const [approved, setApproved] = useState(SITUATION_LINES.slice(0, 6).map(line => line.approved));
  const notify = (message: string) => { setNotice(message); setPanel(null); };

  return (
    <main className="min-h-[100dvh] bg-[#f4f3f0] p-4 text-[#203348] md:p-7" style={{ fontFamily: "Inter, sans-serif" }}>
      <div className="mx-auto max-w-[1100px]">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-[#dadddf] pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#d4dbe2] bg-[#e9edf1] text-[12px] font-semibold text-[#0B2545]">04</span>
            <h1 className="text-[17px] font-semibold tracking-[-0.4px]">After signing</h1>
            <ChevronDown size={15} className="text-[#82909b]" />
          </div>
          <span className="text-[11px] text-[#77828c]">Devis {QUOTATION.code} <span className="mx-2 text-[#b8bdc3]">/</span> {QUOTATION.contractor}</span>
        </header>

        <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[24px] font-semibold tracking-[-0.8px] text-[#0B2545]">Documents & payments</h2>
            <p className="mt-1.5 text-[13px] text-[#79818a]">Everything under this signed Devis, one document at a time.</p>
          </div>
          <div className="rounded-lg border border-[#dfe2e4] bg-[#eeefed] px-3.5 py-2 text-right">
            <div className="text-[10px] text-[#77828c]">Signed commitment</div>
            <div className="mt-0.5 text-[14px] font-semibold tabular-nums">{QUOTATION.signedTtc} <span className="text-[10px] font-normal text-[#77828c]">TTC</span></div>
          </div>
        </div>

        <section className="mb-7">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2.5 text-[15px] font-semibold">Invoices <span className="text-[12px] font-normal text-[#8a949d]">{INVOICES.length}</span></h3>
            <button className={secondary} onClick={() => setPanel("Add invoice")}><Plus size={14} />Add invoice</button>
          </div>
          <div className="space-y-3">
            {INVOICES.map(invoice => (
              <article key={invoice.id} onClick={() => setPdf(`${invoice.number}.pdf`)} className="group cursor-pointer overflow-hidden rounded-xl border border-[#d7dde2] border-l-[4px] bg-white shadow-[0_2px_4px_#0b254506] transition-shadow hover:shadow-[0_4px_14px_#0b254512]" style={{ borderLeftColor: invoice.kind === "Deposit" ? "#668aab" : "#8d88a8" }}>
                <div className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${invoice.kind === "Deposit" ? "bg-[#eaf1f7] text-[#5d81a1]" : "bg-[#f0eef5] text-[#827b9d]"}`}>
                    {invoice.kind === "Deposit" ? <ArrowDownToLine size={22} strokeWidth={1.6} /> : <FileText size={22} strokeWidth={1.6} />}
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <div className="mb-1 text-[11px] font-medium text-[#798591]">{invoice.kind}</div>
                    <h4 className="text-[17px] font-semibold tracking-[-0.4px]">{invoice.number}</h4>
                    <div className="mt-1 text-[11px] text-[#8a939b]">{invoice.date}</div>
                  </div>
                  <div className="mr-2 text-right">
                    <p className="text-[20px] font-semibold tracking-[-0.5px] tabular-nums">{invoice.ttc} <span className="text-[10px] font-medium tracking-normal text-[#818b94]">TTC</span></p>
                    <p className="mt-1 text-[12px] tabular-nums text-[#88929b]">{invoice.ht} HT</p>
                  </div>
                  <div className="flex w-[128px] flex-col items-stretch gap-2">
                    <span className={`self-center rounded-full px-2.5 py-1 text-[10px] font-medium ${invoice.status === "Approved" ? "bg-[#edf4ef] text-[#47715c]" : "bg-[#f7f0e4] text-[#9b7031]"}`}>{invoice.status === "Approved" && <Check size={10} className="mr-1 inline" />}{invoice.status}</span>
                    <button className={primary} onClick={event => { event.stopPropagation(); setPdf(`${invoice.number}.pdf`); }}><FileText size={14} />View PDF</button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eff0f1] bg-[#fdfdfc] px-5 py-2.5 text-[11px] text-[#85909a]">
                  <span className="flex items-center gap-1.5"><BadgeCheck size={13} className={invoice.certified ? "text-[#668572]" : "text-[#a2aab1]"} />{invoice.certified ? `Certified in ${invoice.certified}` : "Not yet certified"}</span>
                  <div className="flex items-center gap-5">
                    <button className="flex items-center gap-1.5 hover:text-[#0B2545]" onClick={event => { event.stopPropagation(); setPanel(`Notes · ${invoice.number}`); }}><MessageSquare size={13} />Notes <span className="text-[#536474]">{invoice.notes + (savedNote && invoice.id === 1 ? 1 : 0)}</span></button>
                    <button className="flex items-center gap-1 hover:text-[#0B2545]" onClick={event => { event.stopPropagation(); setPanel(`Project Invoicing · ${invoice.number}`); }}>Invoicing<ArrowUpRight size={13} /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="mb-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2.5 text-[15px] font-semibold">Situations de travaux <span className="text-[12px] font-normal text-[#8a949d]">{SITUATIONS.length}</span></h3>
            <button className={secondary} onClick={() => setPanel("Upload situation")}><Upload size={14} />Upload situation</button>
          </div>
          {SITUATIONS.map(situation => (
            <article key={situation.id} className={`overflow-hidden rounded-xl border-2 bg-white shadow-[0_3px_12px_#b78a4218] ${confirmed ? "border-[#d7dde2]" : "border-[#d5aa60]"}`}>
              {!confirmed && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ead7b4] bg-[#fbf3e4] px-5 py-2.5">
                  <span className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.02em] text-[#77541e]">
                    <AlertTriangle size={14} />
                    NEEDS YOUR REVIEW
                  </span>
                  <span className="text-[11px] text-[#866a3d]">{situation.linesToReview} lines · {situation.flagged} flagged for checking</span>
                </div>
              )}
              <div className={`flex cursor-pointer flex-wrap items-center gap-4 px-5 py-4 ${confirmed ? "hover:bg-[#fdfcf9]" : "bg-[#fffdf8] hover:bg-[#fcf5e9]"}`} onClick={() => setExpanded(!expanded)}>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#faf0df] text-[#a37a38]"><Layers3 size={22} strokeWidth={1.6} /></div>
                <div className="min-w-[180px] flex-1">
                  <p className="mb-1 text-[11px] font-medium text-[#987744]">Monthly progress claim · {situation.file}</p>
                  <h4 className="text-[17px] font-semibold tracking-[-0.4px]">Situation n°{situation.number}</h4>
                  <p className="mt-1 text-[11px] text-[#85909a]">{confirmed ? "Review complete" : "Open the line-by-line comparison below"}</p>
                </div>
                <div className="mr-2 text-right"><p className="text-[20px] font-semibold tracking-[-0.5px] tabular-nums">{situation.netHt} <span className="text-[10px] font-medium tracking-normal text-[#818b94]">HT</span></p><p className="mt-1 text-[11px] text-[#89939d]">Net this period</p></div>
                <div className="flex w-[155px] flex-col items-stretch gap-2">
                  {confirmed && <span className="self-center rounded-full bg-[#edf4ef] px-2.5 py-1 text-[10px] font-medium text-[#47715c]">Confirmed</span>}
                  <button className={`${primary} ${confirmed ? "" : "bg-[#8b5e1b] hover:bg-[#704813]"}`} onClick={event => { event.stopPropagation(); setExpanded(!expanded); }}>{expanded ? "Close review" : confirmed ? "View review" : "Review situation"}{expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
                </div>
              </div>
              {expanded && (
                <div className="border-t border-[#e5e8eb] bg-[#f9faf9]">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <span className="text-[12px] font-medium">Line-by-line review <span className="ml-2 font-normal text-[#8a939b]">{situation.linesToReview} lines · {situation.flagged} flagged</span></span>
                    <button className="flex items-center gap-1.5 text-[11px] text-[#64798a] hover:text-[#0B2545]" onClick={() => setPdf(situation.file)}><FileText size={13} />View PDF<ArrowUpRight size={12} /></button>
                  </div>
                  <div className="overflow-x-auto px-5">
                    <table className="w-full min-w-[670px] border-collapse text-[11px]">
                      <thead className="text-[10px] text-[#89939b]"><tr className="border-y border-[#e6e9eb]"><th className="py-2 text-left font-medium">#</th><th className="py-2 pl-3 text-left font-medium">Description</th><th className="py-2 text-right font-medium">Total HT</th><th className="px-3 py-2 text-right font-medium">Prev.</th><th className="py-2 text-right font-medium">Claimed</th><th className="py-2 pl-4 text-right font-medium">Approved %</th></tr></thead>
                      <tbody>{SITUATION_LINES.slice(0, 6).map((line, index) => (
                        <tr key={line.n} className="border-b border-[#e9ecee]">
                          <td className="py-3 text-[#9aa3aa]">{line.n}</td>
                          <td className="max-w-[330px] py-3 pl-3 pr-3 text-[#566473]">{line.desc}{line.flag && <span className="ml-2 inline-block rounded bg-[#f9e9e3] px-1.5 py-0.5 text-[9px] font-medium text-[#a16a54]">{line.flag}</span>}</td>
                          <td className="whitespace-nowrap py-3 text-right tabular-nums">{line.totalHt}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-[#8a949d]">{line.prev}%</td>
                          <td className="py-3 text-right tabular-nums">{line.claimed === null ? "—" : `${line.claimed}%`}</td>
                          <td className="py-2 pl-4 text-right"><input aria-label={`Approved percentage for line ${line.n}`} type="number" min="0" max="100" disabled={confirmed} value={approved[index]} onChange={event => setApproved(values => values.map((value, i) => i === index ? Math.max(0, Math.min(100, Number(event.target.value))) : value))} className="w-[57px] rounded border border-[#d8e0df] bg-white px-2 py-1.5 text-right tabular-nums outline-none focus:border-[#698da6]" /></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <span className="text-[10px] text-[#919ba4]">Preview · first 6 of {situation.linesToReview} lines</span>
                    <button className="flex items-center gap-1.5 text-[11px] font-medium text-[#0B2545] hover:underline" onClick={() => { setConfirmed(!confirmed); setNotice(confirmed ? "Situation moved back to Draft." : "Situation confirmed in this mockup."); }}><Check size={13} />{confirmed ? "Reopen review" : "Confirm review"}</button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between"><h3 className="flex items-center gap-2.5 text-[15px] font-semibold">Avenants <span className="text-[12px] font-normal text-[#8a949d]">{AVENANTS.length}</span></h3><button className={secondary} onClick={() => setPanel("Add avenant")}><Plus size={14} />Add avenant</button></div>
          <div className="flex items-center gap-4 rounded-xl border border-dashed border-[#ccd4da] bg-[#eeefed] px-5 py-5"><FilePlus2 size={23} strokeWidth={1.4} className="text-[#8c9aa6]" /><div><p className="text-[13px] font-medium text-[#637482]">No avenants to this Devis</p><p className="mt-1 text-[11px] text-[#8a949d]">Changes to the agreed scope will appear here as PV or MV.</p></div></div>
        </section>
      </div>

      {notice && <div role="status" className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-xl bg-[#0B2545] px-5 py-3 text-[12px] text-white shadow-lg">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss notification"><X size={14} /></button></div>}
      {pdf && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0b25454d] p-5" onClick={() => setPdf(null)}>
          <div role="dialog" aria-modal="true" aria-label="Floating PDF viewer" className="w-full max-w-[680px] overflow-hidden rounded-2xl border border-[#c8d0d7] bg-[#e9edef] shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="flex items-center justify-between bg-white px-5 py-4"><span className="flex items-center gap-2 text-[13px] font-semibold"><FileText size={16} />{pdf}</span><button onClick={() => setPdf(null)} aria-label="Close PDF viewer"><X size={19} /></button></div>
            <div className="max-h-[75dvh] overflow-auto p-7"><div className="min-h-[500px] bg-white px-10 py-12 shadow-sm"><p className="text-[11px] tracking-widest text-[#77828c]">{QUOTATION.contractor}</p><h2 className="mt-9 text-[28px] font-semibold">{pdf.replace(".pdf", "")}</h2><p className="mt-3 text-[12px] text-[#77828c]">Devis {QUOTATION.code}</p><div className="mt-12 border-y border-[#dce1e5] py-5 text-[13px]">Document preview <span className="float-right text-[#8a949d]">1 / 1</span></div><p className="mt-8 text-[12px] leading-6 text-[#8a949d]">Floating viewer mockup. The original source PDF will be displayed here in the connected application.</p></div></div>
          </div>
        </div>
      )}
      {panel && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0b25454d] p-5" onClick={() => setPanel(null)}>
          <div role="dialog" aria-modal="true" aria-label={panel} className="w-full max-w-[460px] rounded-2xl bg-[#fcfcfa] p-6 shadow-2xl" onClick={event => event.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between"><h2 className="text-[18px] font-semibold">{panel}</h2><button onClick={() => setPanel(null)} aria-label="Close dialog"><X size={18} /></button></div>
            {panel.startsWith("Notes") ? <><p className="mb-4 text-[12px] text-[#7b8791]">{savedNote || (panel.includes("FC261113") ? "Please check the claimed progress before certification." : "No notes yet. Leave a note for your team.")}</p><textarea className="min-h-[110px] w-full rounded-lg border border-[#d5dce0] bg-white p-3 text-[13px]" placeholder="Write a note…" value={note} onChange={event => setNote(event.target.value)} /><button className={`${primary} mt-4`} onClick={() => { if (note.trim()) { setSavedNote(note); setNote(""); notify("Note saved in this preview."); } }}>Save note</button></> :
              panel.startsWith("Project") ? <><p className="text-[13px] leading-6 text-[#77828c]">This action opens the document in the project's Invoicing workspace. Navigation is represented here without leaving the mockup.</p><div className="mt-4 rounded-lg border border-[#dde2e6] p-4 text-[13px]"><FileCheck2 size={18} className="mb-2" />{QUOTATION.contractor}<br /><span className="text-[11px] text-[#88929b]">Devis {QUOTATION.code}</span></div></> :
              <><p className="mb-4 text-[12px] leading-5 text-[#7b8791]">Attach a document to Devis {QUOTATION.code}. This preview does not upload files.</p><label className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-[#bcc9d2] bg-[#f0f3f4] p-8 text-[12px]"><Upload size={24} className="text-[#8396a5]" />Choose a PDF<input type="file" accept=".pdf" className="max-w-full text-[11px]" /></label><button className={`${primary} mt-5`} onClick={() => notify("Document selected — preview only, no file uploaded.")}>Continue<ArrowUpRight size={14} /></button></>}
          </div>
        </div>
      )}
    </main>
  );
}
