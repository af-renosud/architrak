import "./_group.css";
import { useState } from "react";
import { ArrowDown, ArrowUpRight, Check, CheckCheck, ChevronDown, ChevronUp, Clock3, FileCheck2, FileText, GitBranch, MessageSquare, Plus, ReceiptText, Upload, X } from "lucide-react";
import { AVENANTS, INVOICES, QUOTATION, SITUATIONS, SITUATION_LINES } from "./_data";

const action = "inline-flex items-center justify-center gap-2 rounded-lg border border-[#0B2545]/15 bg-[#fffefa] px-3 py-2 text-xs font-medium text-[#0B2545] transition-colors hover:bg-[#edf1f5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2545]";

export function MoneyTimeline() {
  const [expanded, setExpanded] = useState(true);
  const [allLines, setAllLines] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [notes, setNotes] = useState<Record<string, string[]>>({});
  const [approvals, setApprovals] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState("");
  const total = INVOICES.reduce((sum, invoice) => sum + Number(invoice.ttc.replaceAll(" ", "").replace("€", "").replace(",", ".")), 0);
  const money = (value: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);
  const situation = SITUATIONS[0];
  const invoiceCard = (invoice: typeof INVOICES[number]) => (
    <div className="relative ml-9 md:ml-[148px]" key={invoice.id}>
      <div className="absolute -left-9 top-7 z-10 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border-[5px] border-[#f8f7f3] bg-[#dbe6ef] text-[#365a77] md:-left-8"><ReceiptText size={13} /></div>
      <div className="absolute -left-[148px] top-8 hidden w-[95px] text-right text-xs tabular-nums text-[#717780] md:block">{invoice.date}</div>
      <article className="overflow-hidden rounded-xl border border-[#ccd6df] bg-[#fffefa] shadow-[0_2px_3px_#0b254504]">
        <div className="flex flex-wrap items-start justify-between gap-4 p-5">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-[#4c6b85]"><ReceiptText size={14} /><span>Invoice</span><span className="text-[#b1bec9]">/</span><span>{invoice.kind}</span></div>
            <h3 className="text-[17px] font-semibold tracking-tight">{invoice.number}</h3>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
              <span className={invoice.status === "Approved" ? "inline-flex items-center gap-1 text-[#2f6b57]" : "inline-flex items-center gap-1 text-[#866733]"}>{invoice.status === "Approved" ? <Check size={13} /> : <Clock3 size={13} />}{invoice.status}</span>
              <span className="h-3 w-px bg-[#d9ddd9]" />
              <span className={invoice.certified ? "inline-flex items-center gap-1 text-[#526b60]" : "text-[#7b807f]"}>{invoice.certified && <FileCheck2 size={13} />}{invoice.certified ? `Certified in ${invoice.certified}` : "Not yet certified"}</span>
            </div>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-[22px] font-semibold tracking-tight">{invoice.ttc} <span className="text-[11px] font-normal text-[#6a7480]">TTC</span></p>
            <p className="mt-1 text-xs text-[#74808b]">{invoice.ht} HT</p>
            <p className="mt-2 text-xs text-[#74808b] md:hidden">{invoice.date}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#e6e8e7] bg-[#f5f7f7] px-5 py-2.5">
          <button className={action} onClick={() => setPdf(`${invoice.number}.pdf`)}><FileText size={14} />View PDF</button>
          <button className={`${action} !border-transparent !bg-transparent`} onClick={() => setPanel(`Notes · ${invoice.number}`)}><MessageSquare size={14} />Notes <span className="rounded bg-[#e6ecef] px-1.5 py-0.5 text-[10px]">{invoice.notes + (notes[invoice.number]?.length || 0)}</span></button>
          <button className="ml-auto inline-flex items-center gap-1.5 px-1 py-2 text-xs font-medium text-[#526778] hover:underline" onClick={() => setPanel(`Project Invoicing · ${invoice.number}`)}>Open in Invoicing<ArrowUpRight size={14} /></button>
        </div>
      </article>
    </div>
  );

  return (
    <main className="min-h-[100dvh] bg-[#f0efeb] p-3 text-[#0B2545] md:p-7" style={{ fontFamily: "Inter, sans-serif" }}>
      <section className="mx-auto max-w-[1100px] overflow-hidden rounded-2xl border border-[#deded6] bg-[#f8f7f3]">
        <div className="flex items-center justify-between border-b border-[#e2e3dc] px-5 py-4 md:px-7">
          <h1 className="flex items-center gap-3 text-sm font-semibold"><span className="text-xs font-medium text-[#8b928f]">04</span>After signing<ChevronDown size={15} /></h1>
          <span className="hidden text-xs text-[#818984] sm:block">Devis {QUOTATION.code}</span>
        </div>
        <header className="px-5 pb-6 pt-7 md:px-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="mb-2 text-[10px] font-semibold tracking-[.12em] text-[#78817d]">{QUOTATION.contractor}</p><h2 className="text-[25px] font-semibold tracking-[-.035em]">The money timeline</h2><p className="mt-1.5 text-[13px] text-[#777f7b]">Every document. One signed commitment.</p></div>
            <div className="mt-1 inline-flex items-center gap-2 rounded-full border border-[#dcc694] bg-[#f5ecd8] px-3 py-1.5 text-xs font-medium text-[#806020]"><span className="h-1.5 w-1.5 rounded-full bg-[#aa8239]" />{confirmed ? "Review complete" : "1 Situation needs review"}</div>
          </div>
          <div className="mt-6 grid grid-cols-1 divide-y divide-[#dce0db] rounded-xl border border-[#dce0db] bg-[#efeee8] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="px-5 py-4"><p className="text-xs text-[#707972]">Signed amount <span className="ml-1 text-[#969c96]">TTC</span></p><p className="mt-1.5 text-xl font-semibold tabular-nums tracking-tight">{QUOTATION.signedTtc}</p></div>
            <div className="px-5 py-4"><p className="text-xs text-[#707972]">Invoiced to date <span className="ml-1 text-[#969c96]">TTC</span></p><p className="mt-1.5 text-xl font-semibold tabular-nums tracking-tight">{money(total)}</p><div className="mt-2 h-1 max-w-48 rounded-full bg-[#dce1df]"><div className="h-1 w-[35%] rounded-full bg-[#56738b]" /></div></div>
            <div className="px-5 py-4"><p className="text-xs text-[#707972]">Certified to date <span className="ml-1 text-[#969c96]">TTC</span></p><p className="mt-1.5 text-xl font-semibold tabular-nums tracking-tight">{INVOICES[0].ttc}</p><p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#527062]"><CheckCheck size={13} />Certificat {INVOICES[0].certified}</p></div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#6f7978]"><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#6385a0]" />Invoices <b className="font-semibold text-[#31495b]">{INVOICES.length}</b></span><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#b78d43]" />Situations de travaux <b className="font-semibold text-[#31495b]">{SITUATIONS.length}</b></span><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#8b8596]" />Avenants <b className="font-semibold text-[#31495b]">{AVENANTS.length}</b></span><span className="ml-auto hidden items-center gap-1 text-[11px] md:inline-flex">Oldest first<ArrowDown size={12} /></span></div>
        </header>
        <div className="relative mx-5 pb-7 md:mx-7">
          <div className="absolute bottom-16 left-0 top-3 w-px bg-[#d7ddd9] md:left-[116px]" />
          <div className="relative mb-5 ml-9 flex items-center gap-2 py-1 text-xs text-[#6c7c70] md:ml-[148px]"><span className="absolute -left-9 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full bg-[#e0e8dc] ring-[5px] ring-[#f8f7f3] md:-left-8"><Check size={12} /></span><span className="font-semibold">Devis signed</span><span className="text-[#8d948e]">The commitment starts here</span></div>
          <div className="space-y-5">
            {invoiceCard(INVOICES[0])}
            <div className="relative ml-9 md:ml-[148px]">
              <span className="absolute -left-9 top-7 z-10 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border-[5px] border-[#f8f7f3] bg-[#e8cf9b] text-[#896324] md:-left-8"><FileCheck2 size={14} /></span>
              <span className="absolute -left-[148px] top-8 hidden w-[95px] text-right text-xs leading-5 text-[#7f8176] md:block">Progress claim<br /><span className="text-[10px] text-[#9a9b91]">Before certification</span></span>
              <article className="overflow-hidden rounded-xl border border-[#cdb278] bg-[#fffdf6] shadow-[0_2px_5px_#a3843610]">
                <div className="flex flex-wrap items-start justify-between gap-3 p-5">
                  <div><p className="mb-2 flex items-center gap-2 text-[11px] font-semibold text-[#977031]"><FileCheck2 size={14} />Situation de travaux</p><button onClick={() => setExpanded(!expanded)} className="flex items-center gap-2 text-[18px] font-semibold tracking-tight hover:underline">Situation n°{situation.number}{expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}</button><p className="mt-1.5 text-xs text-[#817c70]">{situation.file}</p></div>
                  <div className="text-right"><p className="text-[22px] font-semibold tabular-nums tracking-tight">{situation.netHt} <span className="text-[11px] font-normal text-[#817c70]">net HT</span></p><span className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#efe0bc] px-2 py-1 text-[11px] font-semibold text-[#7b5a20]">{confirmed ? <Check size={12} /> : <Clock3 size={12} />}{confirmed ? "Confirmed" : situation.status}</span></div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e9ddbf] bg-[#f7efdc] px-5 py-3">
                  <button onClick={() => setExpanded(!expanded)} className="text-xs font-semibold text-[#805e22]">{expanded ? "Review open" : "Open line-by-line review"} <span className="ml-2 font-normal">{situation.linesToReview} lines · {situation.flagged} flagged</span></button><button className={`${action} !border-[#d7c59f]`} onClick={() => setPdf(situation.file)}><FileText size={14} />View PDF</button>
                </div>
                {expanded && <div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[650px] border-collapse text-left text-[11px]">
                      <thead className="bg-[#faf7ee] text-[10px] text-[#8a8577]"><tr><th className="py-3 pl-5 font-medium">#</th><th className="px-3 font-medium">Description</th><th className="whitespace-nowrap px-3 text-right font-medium">Total HT</th><th className="px-2 text-right font-medium">Prev.</th><th className="px-2 text-right font-medium">Claimed</th><th className="pr-5 text-right font-medium">Approved</th></tr></thead>
                      <tbody>{SITUATION_LINES.slice(0, allLines ? undefined : 6).map(line => <tr key={line.n} className="border-t border-[#eeece3] hover:bg-[#f6f4ea]"><td className="py-3 pl-5 text-[#99998c]">{line.n}</td><td className="max-w-[300px] px-3 leading-5 text-[#4a514f]">{line.desc}{line.flag && <span className="ml-2 inline-flex rounded bg-[#f4e1dc] px-1.5 text-[9px] font-semibold text-[#a05d4b]">{line.flag}</span>}</td><td className="whitespace-nowrap px-3 text-right tabular-nums">{line.totalHt}</td><td className="px-2 text-right text-[#95988f]">{line.prev}%</td><td className={`px-2 text-right tabular-nums ${line.flag ? "text-[#a05d4b]" : "text-[#95988f]"}`}>{line.claimed === null ? "—" : `${line.claimed}%`}</td><td className="pr-5 text-right"><label className="inline-flex items-center gap-1"><input aria-label={`Approved percentage for line ${line.n}`} type="number" min={0} max={100} disabled={confirmed} value={approvals[line.n] ?? line.approved} onChange={e => setApprovals({ ...approvals, [line.n]: Math.max(0, Math.min(100, Number(e.target.value))) })} className="w-10 rounded border border-[#dddccf] bg-[#fffefa] px-1 py-1 text-right text-[11px] outline-[#b69858]" /><span className="text-[#94958c]">%</span></label></td></tr>)}</tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e9ddbf] px-5 py-3"><button className="text-[11px] font-medium text-[#7b7565] hover:underline" onClick={() => setAllLines(!allLines)}>{allLines ? "Show first 6 lines" : `Show all ${SITUATION_LINES.length} preview lines`} <ChevronDown size={11} className="ml-1 inline" /></button><button onClick={() => setConfirmed(!confirmed)} className="inline-flex items-center gap-2 rounded-lg bg-[#0B2545] px-3 py-2 text-xs font-medium text-[#faf8f0] hover:bg-[#203f61]">{confirmed ? <CheckCheck size={13} /> : <Check size={13} />}{confirmed ? "Confirmed · reopen review" : "Confirm review"}</button></div>
                </div>}
              </article>
            </div>
            {invoiceCard(INVOICES[1])}
            <div className="relative ml-9 md:ml-[148px]">
              <span className="absolute -left-9 top-5 flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full bg-[#e8e5ec] text-[#89818e] ring-[5px] ring-[#f8f7f3] md:-left-8"><GitBranch size={12} /></span>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#d6d2da] bg-[#f2f0f2] px-5 py-4"><div><h3 className="text-[13px] font-semibold text-[#736d7d]">Avenants <span className="ml-1 font-normal">({AVENANTS.length})</span></h3><p className="mt-1 text-xs text-[#918b94]">No variations. Your signed scope is unchanged.</p></div><span className="text-[10px] text-[#aaa4ad]">PV / MV</span></div>
            </div>
            <div className="relative ml-9 pt-2 md:ml-[148px]"><span className="absolute -left-9 top-3 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border border-[#b9c5c8] bg-[#f8f7f3] ring-[5px] ring-[#f8f7f3] md:-left-8"><Plus size={12} /></span><p className="mb-3 text-[11px] font-semibold text-[#7d8680]">NEXT STEP</p><div className="flex flex-wrap gap-2"><button className={action} onClick={() => setPanel("Add invoice")}><Plus size={14} />Add invoice</button><button className={action} onClick={() => setPanel("Upload situation")}><Upload size={14} />Upload situation</button><button className={action} onClick={() => setPanel("Add avenant")}><GitBranch size={14} />Add avenant</button></div></div>
          </div>
        </div>
      </section>
      {notice && <button onClick={() => setNotice("")} className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0B2545] px-5 py-3 text-sm text-[#f8f7f3] shadow-lg">{notice} <X size={13} className="ml-3 inline" /></button>}
      {pdf && <div className="fixed bottom-5 right-5 top-5 z-40 flex w-[min(560px,calc(100vw-40px))] flex-col overflow-hidden rounded-2xl border border-[#bbc6cf] bg-[#e6e8e8] shadow-2xl"><div className="flex items-center justify-between bg-[#0B2545] px-5 py-4 text-sm text-[#f8f7f3]"><span className="flex items-center gap-2"><FileText size={16} />{pdf}</span><button aria-label="Close PDF viewer" onClick={() => setPdf(null)}><X size={19} /></button></div><div className="flex-1 overflow-auto p-6"><div className="min-h-[600px] bg-[#fffefa] p-8 shadow-sm"><p className="text-[10px] tracking-[.15em] text-[#7f898b]">DOCUMENT PREVIEW · SAMPLE</p><h2 className="mt-10 text-xl font-semibold">{QUOTATION.contractor}</h2><p className="mt-2 text-sm">{pdf}</p><div className="my-8 border-t border-[#ddd]"/><p className="text-xs">Devis {QUOTATION.code}</p><p className="mt-6 text-sm text-[#78828a]">Preview representation. The original PDF is not included in this mockup.</p>{SITUATION_LINES.slice(0,6).map(l => <div key={l.n} className="flex justify-between gap-5 border-b border-[#eee] py-4 text-[10px]"><span>{l.desc}</span><span className="whitespace-nowrap">{l.totalHt}</span></div>)}</div></div><div className="py-3 text-center text-xs text-[#6e7a80]">Page 1 of 1</div></div>}
      {panel && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b25452e] p-5" onClick={() => setPanel(null)}><section role="dialog" aria-modal="true" aria-label={panel} onClick={e => e.stopPropagation()} className="w-full max-w-lg rounded-2xl border border-[#d6dbd9] bg-[#faf9f4] p-6 shadow-xl"><div className="mb-6 flex items-center justify-between"><h2 className="text-lg font-semibold">{panel}</h2><button aria-label="Close dialog" onClick={() => setPanel(null)}><X size={20} /></button></div>{panel.startsWith("Notes") ? <><p className="mb-3 text-xs text-[#78817b]">Notes stay attached to this invoice.</p>{(notes[panel.split(" · ")[1]] || []).map((text, i) => <p key={i} className="mb-2 rounded-lg border border-[#dfe3df] p-3 text-sm">{text}</p>)}{panel.endsWith(INVOICES[1].number) && <p className="mb-3 rounded-lg bg-[#eeeee5] p-3 text-xs text-[#71776d]">1 existing note · content not included in sample data.</p>}<textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Add a note…" className="min-h-28 w-full rounded-lg border border-[#ccd3ce] bg-[#fffefa] p-3 text-sm" /><button className={`${action} mt-3`} disabled={!note.trim()} onClick={() => { const key = panel.split(" · ")[1]; setNotes({ ...notes, [key]: [...(notes[key] || []), note] }); setNote(""); }}>Save note</button></> : panel.startsWith("Project") ? <><p className="text-sm text-[#6f7c79]">Project Invoicing / {QUOTATION.contractor}</p><div className="my-5 space-y-3">{INVOICES.map(i => <div key={i.id} className="flex justify-between rounded-lg border border-[#d9dfda] p-3 text-sm"><span>{i.number}</span><strong>{i.ttc}</strong></div>)}</div><p className="text-xs text-[#7e8980]">Project navigation preview. No external app is connected.</p></> : <><p className="mb-4 text-sm text-[#7d867f]">Attach a document to Devis {QUOTATION.code}.</p><label className="block rounded-xl border border-dashed border-[#aebcb4] bg-[#f1f2eb] p-7 text-center"><Upload size={23} className="mx-auto mb-3 text-[#6f8376]" /><span className="block text-sm">Choose a PDF document</span><input type="file" accept=".pdf" className="mt-4 w-full text-xs" onChange={e => { if (e.target.files?.[0]) setNotice(`${e.target.files[0].name} selected · preview only`); }} /></label><p className="mt-4 text-xs text-[#969d96]">Mockup only. Files are not uploaded or stored.</p></>}</section></div>}
    </main>
  );
}
