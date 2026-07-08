import { Link } from 'react-router-dom';

/* Draft transparency statement, in-product. PLACEHOLDER WORDING — to be
   reviewed by the University's Information Governance Office before any
   real data flows (Stage 2 gate). Kept deliberately plain-English. The
   principles it encodes: all purposes declared up front (including
   promotion evidence + accreditation), voluntary participation, public
   task / legitimate interests basis (not consent), staff rights, and the
   no-learner-PII position for HEAT. */

export function AboutYourData() {
  return (
    <div className="container page">
      <div className="page__head">
        <span className="eyebrow">Transparency</span>
        <h1 className="page__title">About your data</h1>
        <p className="page__lead">What this system records, why, and what it's used for — in plain English.</p>
      </div>

      <div className="notice notice--soft" style={{ marginBottom: '2rem' }}>
        Draft wording for the prototype. To be reviewed and approved by the University's Information Governance Office before the system handles real records.
      </div>

      <div className="card" style={{ maxWidth: '820px' }}>
        <div className="stack" style={{ gap: '1.25rem' }}>
          <section>
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '0.5rem' }}>What we record</h3>
            <p className="muted">
              When you log an engagement activity, the system keeps a record of the activity itself (plans, delivery details, evaluations) and the fact that you created and updated it — your name, University email, department, and the history of actions on each record. It does not hold sensitive personal information, and it never stores personal details of members of the public or school pupils who take part in your activities: participant data for widening-participation tracking is collected separately via consent forms and held in the national HEAT service, not here.
            </p>
          </section>
          <section>
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '0.5rem' }}>What it's used for</h3>
            <p className="muted">
              Your records serve you first: a complete personal history of your engagement work, guidance at each stage, and — as the achievement framework develops — a verified evidence base you can download and use, for example in promotion cases. The same records let the FSE Engagement team support activities, manage approvals, and understand engagement across the Faculty; and they provide the aggregated, anonymised numbers the University must report externally (for example the annual HE-BCI/HEBCIS return). Leadership reporting uses aggregated views by department and theme, not league tables of individuals.
            </p>
          </section>
          <section>
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '0.5rem' }}>The basis for this</h3>
            <p className="muted">
              Recording the engagement work of University staff is part of the University's public task and its legitimate operational interests — the same footing as other work records. Using this system is voluntary, and it replaces information most colleagues already share by email and spreadsheet; putting it here simply makes it work harder for you.
            </p>
          </section>
          <section>
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '0.5rem' }}>Your rights</h3>
            <p className="muted">
              You can see everything the system holds about you (your activity list is exactly that), ask for corrections, and contact the Information Governance Office about access requests or concerns. Records are kept in line with the University's retention schedule and then removed.
            </p>
          </section>
        </div>
        <p style={{ marginTop: '1.5rem' }}><Link to="/" className="btn btn--ghost">Back to my activities</Link></p>
      </div>
    </div>
  );
}
