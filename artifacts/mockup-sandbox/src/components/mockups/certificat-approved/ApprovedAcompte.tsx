import type { ReactNode } from "react";
import "./_group.css";

function Letterhead({ appendix }: { appendix?: string }) {
  return <header className="letterhead">
    <div><div className="brand">ARCHITECTS–FRANCE</div><div className="brand-sub">SAS ARCHITECTS-FRANCE · Architecture & project management</div></div>
    <div className="doc-meta"><strong><span>CERTIFICATE</span><span className="certificate-no">C3</span>{appendix && <span className="appendix-tag">/ {appendix}</span>}</strong>01/12/2026 · AD-A01AA380</div>
  </header>;
}

function Footer({ page, label }: { page: number; label: string }) {
  return <footer className="footer"><span>LIVERMORE/DANCE (AUMES) 1181/2 · AD-A01AA380</span><span>C3 · {label}</span><span>{page} / 3</span></footer>;
}

function Heading({ number, children }: { number: string; children: ReactNode }) {
  return <div className="section-head"><span className="section-number">{number}</span><h2>{children}</h2></div>;
}

const projectRows = [
  ["CHP.1.HOUSE", "Midi Chape", "4 471,00 €", "0,00 €", "4 471,00 €"],
  ["CL.1.DUCTED CLIM + PB.1.BOUCLAGE + PB.2.RESEAUX DIVERS", "Saune Pascal", "21 579,78 €", "0,00 €", "21 579,78 €"],
  ["FD.1.BAND + GO.1.CARROTAGE", "JBM", "2 817,50 €", "195,00 €", "2 622,50 €"],
  ["MN.1.BOIS", "Menuiserie Bourniquel", "14 393,76 €", "0,00 €", "14 393,76 €"],
  ["PL.1.PLACO MAISON", "Avignon Frères", "31 974,50 €", "0,00 €", "31 974,50 €"],
  ["RP.1.PEINTURE + BETON CIRE", "sarl EBP", "46 941,20 €", "0,00 €", "46 941,20 €"],
];

export function ApprovedAcompte() {
  return <main className="cert-review">
    <aside className="review-note" aria-label="Design review notes">
      <div className="eyebrow">Proposed layout · Reviewer’s note · Not part of the PDF</div>
      <h2>What changed and why</h2>
      <ul>
        <li><strong>Lead with the instruction:</strong> pay JBM 214,50 € for GO.1.CARROTAGE, not a list of unrelated works.</li>
        <li><strong>Make page 1 self-contained:</strong> scope, calculation, bank details and payment reference sit together.</li>
        <li><strong>Name the transaction:</strong> this is a 30% opening Acompte on one signed Devis, not a balance for all JBM works.</li>
        <li><strong>Move context behind the action:</strong> contractor records and project finances become labelled appendices.</li>
        <li><strong>Separate signed from unsigned:</strong> the pending Devis has its own box and never enters signed totals.</li>
        <li><strong>Separate invoices from certificates:</strong> invoice records cannot be mistaken for payment authorisations.</li>
        <li><strong>Make retention visible:</strong> C3 has no Retenue de Garantie because it is an Acompte; a progress Certificat shows rate, current holdback and cumulative balance.</li>
        <li><strong>Keep the audit trail, reduce the noise:</strong> three purposeful pages, with historical costs isolated and every total labelled.</li>
        <li><strong>Retain the certificate wording:</strong> the certificate number is reversed in white inside a navy box in the header.</li>
        <li><strong>Use the agreed rate only:</strong> on an ordinary progress Certificat, show the contract rate, current retention and retained-to-date separately; bank guarantee means no cash retention.</li>
      </ul>
    </aside>

    <article className="sheet" aria-label="Page 1 — Payment instruction">
      <Letterhead />
      <div className="eyebrow">Payment instruction · Opening deposit</div>
      <h1 className="page-title">Certificat de Paiement — Acompte</h1>
      <p className="subtitle">SAS ARCHITECTS-FRANCE instructs the client to make the payment below.</p>

      <div className="client-strip">
        <div><div className="eyebrow">Issued to</div><strong>SPENCER LIVERMORE</strong><span className="small muted">8 Rue Corneille · 34530 Aumes</span></div>
        <div><div className="eyebrow">Project</div><strong>LIVERMORE/DANCE (AUMES) 1181/2</strong><span className="small muted">ArchiDoc reference: AD-A01AA380</span></div>
      </div>

      <section className="payment-hero">
        <div><div className="eyebrow">Pay JBM · For this Devis only</div><h2>GO.1.CARROTAGE</h2><p>30% Acompte on the signed Devis</p></div>
        <div className="amount-side"><div className="amount">214,50 €</div><div className="small">TTC · Amount to pay</div></div>
      </section>
      <div className="in-words">Two hundred fourteen euros and fifty cents</div>

      <section className="scope">
        <div className="eyebrow">Scope of this certificate <span className="badge">Signed Devis</span></div>
        <h3>Travaux supplémentaires v2 - traversée de plancher R+2</h3>
        <p className="small">Concrete core drilling for utility passages</p>
        <p className="small muted">Lot GO Gros oeuvre maçonnerie · Devis: 650,00 € HT / 715,00 € TTC</p>
      </section>

      <section className="calc" aria-label="Deposit calculation">
        <div><div className="eyebrow">How the amount is calculated</div><p className="small muted" style={{ marginTop: 8 }}>30% × 650,00 € HT = 195,00 € HT.<br />No earlier certificate for this Devis.</p><p className="retention-explainer"><strong>Retenue de Garantie: 0,00 €.</strong> No retention is withheld on an opening Acompte.</p></div>
        <div><table><tbody>
          <tr><td>Acompte · 30% HT</td><td>195,00 €</td></tr>
          <tr><td>TVA · 10%</td><td>19,50 €</td></tr>
          <tr className="retention-zero"><td>Retenue de Garantie · not withheld on an Acompte</td><td>0,00 €</td></tr>
          <tr className="total"><td>Amount to pay TTC</td><td>214,50 €</td></tr>
        </tbody></table></div>
      </section>

      <section>
        <Heading number="01">Make your payment</Heading>
        <div className="bank">
          <div className="bank-top"><div><div className="eyebrow">Beneficiary</div><strong>JBM</strong></div><div className="small muted" style={{ textAlign: "right" }}>Banque Populaire du Sud<br />Bank transfer</div></div>
          <p className="small muted">LE CAMP DE PONS II · 3 RUE AUGUSTE GENIES<br />SIRET 81416996700027</p>
          <div className="bank-details"><div><div className="eyebrow">IBAN</div><div className="bank-code">FR76 1660 7002 4198 1215 4576 593</div></div><div><div className="eyebrow">BIC</div><div className="bank-code">CCBPFRPPPPG</div></div></div>
          <div className="payment-reference"><div className="eyebrow">Use this exact payment reference</div><strong>AD-A01AA380 C3 / GO.1.CARROTAGE</strong></div>
        </div>
        <p className="notice"><strong>Payment attention.</strong> Pay the exact amount of 214,50 €. If paying from more than one account, the transfers must total this amount. All bank and transfer fees remain yours; no fees may be deducted from the recipient’s payment.</p>
        <p className="notice"><strong>About this Acompte.</strong> This is an opening deposit on the signed Devis, before works are invoiced. No Retenue de Garantie or compte prorata applies. The full deposit is deducted from the next Certificat de Paiement for GO.1.CARROTAGE; the total project cost is unchanged.</p>
      </section>
      <p className="authority"><strong>Issued by SAS ARCHITECTS-FRANCE</strong> · 2 Route d’Aigues-Vives, 34480 Cabrerolles<br />SIRET 953 443 918 00016 · Order of Architects Occitanie S24348</p>
      <Footer page={1} label="Payment instruction" />
    </article>

    <article className="sheet appendix-sheet" aria-label="Page 2 — Contractor context">
      <Letterhead appendix="APPENDIX A" />
      <div className="eyebrow">Supporting context · JBM</div>
      <h1 className="page-title">Contractor record</h1>
      <p className="subtitle">Signed commitments, certificates and invoice records</p>
      <div className="appendix-intro"><strong>For information only — no additional payment is requested here.</strong><br />C3 authorises only the 214,50 € TTC Acompte for GO.1.CARROTAGE on page 1.</div>

      <section className="appendix-section">
        <Heading number="A1">Signed Devis — contracted works only</Heading>
        <table className="data-table"><thead><tr><th style={{ width: "62%" }}>Devis / scope · Status: signed</th><th className="num">Value HT</th><th className="num">Value TTC</th></tr></thead><tbody>
          <tr className="highlight"><td><strong>GO.1.CARROTAGE · Subject of C3</strong><span className="detail">Lot GO Gros oeuvre maçonnerie<br />Travaux supplémentaires v2 - traversée de plancher R+2</span></td><td className="num">650,00 €</td><td className="num">715,00 €</td></tr>
          <tr><td><strong>FD.1.BAND · Other signed Devis</strong><span className="detail">Lot FD Ravalement de façade<br />Bandeau mortier de chaux pour joint périphérique</span></td><td className="num">2 167,50 €</td><td className="num">2 384,25 €</td></tr>
          <tr className="sum"><td>Total signed contract with JBM</td><td className="num">2 817,50 €</td><td className="num">3 099,25 €</td></tr>
        </tbody></table>
      </section>

      <section className="appendix-section">
        <Heading number="A2">Certificates issued — authorisations, not payments</Heading>
        <table className="data-table"><thead><tr><th>Certificate / date</th><th className="num">Amount HT</th><th className="num">Amount TTC</th></tr></thead><tbody>
          <tr><td><span className="muted">Before C3 · No earlier certificates</span></td><td className="num">0,00 €</td><td className="num">0,00 €</td></tr>
          <tr className="highlight"><td><strong>C3 · 01/12/2026</strong><span className="detail">30% Acompte · GO.1.CARROTAGE</span></td><td className="num"><strong>195,00 €</strong></td><td className="num"><strong>214,50 €</strong></td></tr>
          <tr className="sum"><td>Total authorisations issued to date</td><td className="num">195,00 €</td><td className="num">214,50 €</td></tr>
        </tbody></table>
        <div className="ledger-summary"><div><div className="eyebrow">Signed JBM contract HT</div><strong>2 817,50 €</strong></div><div><div className="eyebrow">Less authorisations HT</div><strong>195,00 €</strong></div><div><div className="eyebrow">Remaining to certify HT</div><strong>2 622,50 €</strong></div></div>
        <p className="footnote">Figures include this certificate. They are issued authorisations, not confirmation of payment or contractor receipt. Remaining value is not an unpaid balance or a measure of work completed.</p>
      </section>

      <section className="appendix-section">
        <Heading number="A3">Invoice records — signed Devis only</Heading>
        <table className="data-table"><thead><tr><th>Signed Devis</th><th>Invoice record</th><th className="num">Invoiced TTC</th></tr></thead><tbody>
          <tr><td><strong>GO.1.CARROTAGE</strong></td><td>No invoice referenced in C3<span className="detail">This certificate is a pre-invoice Acompte.</span></td><td className="num">—</td></tr>
          <tr><td><strong>FD.1.BAND</strong></td><td>No invoices recorded</td><td className="num">0,00 €</td></tr>
        </tbody></table>
        <p className="footnote">Invoice records are not certificates or evidence of payment. They are not added to the authorisations above. A dash means no invoiced amount is stated for this Acompte.</p>
      </section>

      <section className="pending-box">
        <div className="pending-top"><strong>A4 · Pending Devis — outside the signed contract</strong><span className="badge pending">Not signed</span></div>
        <strong>GO.2.DÉCOUPE MÉCANIQUE</strong><p className="small muted">Lot GO · Découpe / démolition<br />Cutting and demolition of concrete and masonry stairwell wall</p>
        <div className="inline-values"><span>3 475,00 € HT / 4 170,00 € TTC</span><span>Invoiced: 0,00 € TTC</span></div>
        <p className="footnote">Pending quotations are not contracted liabilities. Excluded from every signed contract and project commitment total; no payment is requested for this Devis.</p>
      </section>
      <Footer page={2} label="Contractor context · Not a payment request" />
    </article>

    <article className="sheet appendix-sheet" aria-label="Page 3 — Project financial context">
      <Letterhead appendix="APPENDIX B" />
      <div className="eyebrow">Supporting context · Whole project</div>
      <h1 className="page-title">Project financial overview</h1>
      <p className="subtitle">LIVERMORE/DANCE (AUMES) 1181/2 · Position including C3</p>
      <div className="appendix-intro"><strong>Context only — these totals are not amounts to pay.</strong><br />Your payment instruction remains 214,50 € TTC to JBM, for GO.1.CARROTAGE only.</div>

      <section className="appendix-section">
        <Heading number="B1">Signed project commitments</Heading>
        <p className="footnote" style={{ marginBottom: 10 }}>Signed Devis only, grouped by contractor. Each certificate is counted once; invoices are not added again. Authorisations issued are not confirmation of payment or receipt.</p>
        <table className="data-table"><thead><tr><th style={{ width: "43%" }}>Devis / contractor</th><th className="num">Signed value<br />HT</th><th className="num">Authorisations<br />issued HT</th><th className="num">Remaining<br />to certify HT</th></tr></thead><tbody>
          {projectRows.map(([devis, contractor, value, issued, remaining]) => <tr key={devis} className={contractor === "JBM" ? "highlight" : undefined}><td><strong>{contractor}</strong><span className="detail">{devis}</span></td><td className="num">{value}</td><td className="num">{issued}</td><td className="num">{remaining}</td></tr>)}
          <tr className="sum"><td>Total HT</td><td className="num">122 177,74 €</td><td className="num">195,00 €</td><td className="num">121 982,74 €</td></tr>
          <tr className="subsum"><td>Total TTC</td><td className="num">138 780,97 €</td><td className="num">214,50 €</td><td className="num">138 566,47 €</td></tr>
        </tbody></table>
        <p className="footnote"><strong>Excluded — not signed:</strong> JBM · GO.2.DÉCOUPE MÉCANIQUE, 3 475,00 € HT / 4 170,00 € TTC. A pending quotation is not a contracted liability.</p>
      </section>

      <section className="appendix-section">
        <Heading number="B2">Historical works — completed outside ArchiTrak</Heading>
        <p className="footnote" style={{ marginBottom: 10 }}>Historical costs recorded by the architect. These amounts are not certified or confirmed paid by ArchiTrak and do not affect the amount payable under C3.</p>
        <table className="data-table historical-table"><thead><tr><th style={{ width: "58%" }}>Historical reference / contractor</th><th className="num">HT</th><th className="num">TTC</th></tr></thead><tbody>
          <tr><td><strong>JBM</strong><span className="detail reference">1181.2.DEMO.GW.TOIT.FACADES</span></td><td className="num">316 122,00 €</td><td className="num">347 734,20 €</td></tr>
          <tr><td><strong>AT Piscines</strong><span className="detail reference">1181.2.PISCINE</span></td><td className="num">18 703,07 €</td><td className="num">22 443,68 €</td></tr>
          <tr><td><strong>EURL Teillon-Métalu d’Oc</strong><span className="detail reference">1182.2.MENUISERIE ACIER 1</span></td><td className="num">21 830,00 €</td><td className="num">23 030,65 €</td></tr>
          <tr className="sum"><td>Total historical works</td><td className="num">356 655,07 €</td><td className="num">393 208,53 €</td></tr>
        </tbody></table>
        <div className="combined"><div><strong>Combined project cost</strong><p className="footnote">Signed commitments + historical works<br />Excludes pending Devis · Not a payment request</p></div><div className="num"><strong>478 832,81 € HT</strong><br /><span>531 989,50 € TTC</span></div></div>
      </section>
      <p className="notice"><strong>How to read these figures.</strong> “Remaining to certify” means signed value less authorisations issued, not money overdue. The Acompte is part of the signed value, not an extra project cost. Only page 1 tells you what to pay now.</p>
      <Footer page={3} label="Project context · Not a payment request" />
    </article>
  </main>;
}
