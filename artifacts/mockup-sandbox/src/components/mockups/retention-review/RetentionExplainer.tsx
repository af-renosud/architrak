import "./retention-review.css";

const commitments = [
  ["Signed market rate", "Use the percentage explicitly agreed for this contract"],
  ["Eligible certified works", "Progress works only · opening Acomptes excluded"],
  ["Previously retained", "The running amount withheld on earlier certificates"],
];

export function RetentionExplainer() {
  return <main className="retention-review">
    <header className="rr-kicker"><span>ARCHITECTS–FRANCE</span><span>PAYMENT CERTIFICATE · C3</span></header>
    <section className="rr-intro">
      <p className="rr-eyebrow">A clear answer to “where is it?”</p>
      <h1>Retenue de Garantie<br /><em>is withheld, not charged.</em></h1>
      <p className="rr-lead">It reduces the amount paid to the contractor when the contract calls for it. It is not an extra fee added to the works.</p>
    </section>

    <section className="rr-document" aria-label="Acompte certificate example">
      <div className="rr-doc-head"><div><span className="rr-eyebrow">THIS CERTIFICATE · OPENING DEPOSIT</span><h2>GO.1.CARROTAGE</h2><p>JBM · C3 · Signed Devis</p></div><div className="rr-amount"><strong>214,50 €</strong><span>TTC · to pay</span></div></div>
      <div className="rr-deposit"><span className="rr-icon">01</span><div><strong>This is an Acompte, not a progress claim.</strong><p>Deposit amount: 30% × 650,00 € HT = 195,00 € HT<br />TVA: 19,50 € · Amount to pay: 214,50 € TTC</p></div></div>
      <div className="rr-retention-row">
        <div><span className="rr-eyebrow">RETENUE DE GARANTIE</span><strong>0,00 €</strong></div>
        <div className="rr-zero-pill">NOT APPLIED TO THIS ACOMPTE</div>
      </div>
      <p className="rr-doc-foot">The full deposit is deducted from the next Certificat de Paiement for GO.1.CARROTAGE. No Retenue de Garantie is taken from this opening deposit.</p>
    </section>

    <section className="rr-process">
      <div className="rr-process-title"><div><p className="rr-eyebrow">ON AN ELIGIBLE PROGRESS CERTIFICATE</p><h2>Here is where the holdback shows up</h2></div><span className="rr-tag">Rate comes from the signed agreement</span></div>
      <div className="rr-steps">
        {commitments.map(([title, detail], index) => <article className="rr-step" key={title}><span className="rr-step-n">0{index + 1}</span><div><h3>{title}</h3><p>{detail}</p></div></article>)}
      </div>
      <div className="rr-math">
        <div><span className="rr-eyebrow">THIS PERIOD’S RETENTION</span><strong>eligible HT × agreed rate − previously retained</strong></div>
        <span className="rr-math-arrow">→</span>
        <div><span className="rr-eyebrow">PAYMENT CALCULATION</span><strong>current amount due − retention withheld this period</strong></div>
      </div>
      <p className="rr-caution"><strong>No rate is assumed.</strong> The figure must come from the signed agreement. If no Retenue de Garantie is agreed, the withheld amount is 0,00 €. An Acompte is shown separately and is not part of this retention calculation.</p>
    </section>

    <section className="rr-ledger">
      <div className="rr-ledger-heading"><div><p className="rr-eyebrow">THE CERTIFICATE SHOULD SHOW BOTH</p><h2>Amount retained · amount payable</h2></div><span className="rr-ledger-note">Illustrative structure — no contract rate supplied</span></div>
      <div className="rr-ledger-table">
        <div className="rr-ledger-row rr-ledger-head"><span>Calculation line</span><span>Where it belongs</span><span>Shown on the certificate</span></div>
        <div className="rr-ledger-row"><strong>Retenue de Garantie · this period</strong><span>Deduction from current payment</span><b>− amount withheld</b></div>
        <div className="rr-ledger-row"><strong>Retenue de Garantie · cumulative</strong><span>Running balance held back</span><b>previously held + this period</b></div>
        <div className="rr-ledger-row rr-ledger-total"><strong>Net to pay this period</strong><span>After valid deductions</span><b>amount actually requested</b></div>
      </div>
    </section>

    <footer className="rr-footer"><span>IN SHORT</span><p>For C3, the answer is <strong>0,00 € withheld</strong> because this is an opening Acompte. On eligible progress certificates, the retained amount should be a named deduction, calculated from the contract’s agreed rate and shown separately from the payment due.</p></footer>
  </main>;
}

export default RetentionExplainer;
