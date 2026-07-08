import { Link } from 'react-router-dom';
import type { Store } from '../store';
import { CURRENT_SUBMITTER, useRole } from '../context/RoleContext';
import { ActivityCard } from '../components/ActivityCard';
import { isTerminal } from '../data/api';
import { isContributor, contributorRoleOf, leadOf } from '../data/types';
import { evaluationOverdue, eventHasPassed } from '../lifecycle/engine';

/* The Submitter's landing page. Shows their own activities, with the
   things that need THEM surfaced first (delivered-but-not-evaluated,
   sent back for changes). Multiple live projects at once is the norm. */

export function MyActivities({ store }: { store: Store }) {
  const { role } = useRole();
  const { items } = store;

  if (!items) return <Loading />;

  // "Mine" = anything I contribute to, in ANY role — the lead is
  // distinguished on the card. In FSE view we still let them see this
  // page but it points them to the dashboard.
  const me = CURRENT_SUBMITTER.email;
  const mine = items.filter(a => isContributor(a, me));
  const live = mine.filter(a => !isTerminal(a));
  const done = mine.filter(a => isTerminal(a));
  // Chasers only chase the accountable lead.
  const needsMe = live.filter(a =>
    leadOf(a).email === me && (
      a.approval === 'changes_requested' ||
      (a.stage === 'deliver' && eventHasPassed(a)) ||
      evaluationOverdue(a, 14)
    ),
  );

  return (
    <div className="container page">
      <div className="page__head spread">
        <div>
          <span className="eyebrow">Welcome back, {CURRENT_SUBMITTER.name.split(' ')[0]}</span>
          <h1 className="page__title">My activities</h1>
          <p className="page__lead">Everything you’re planning, delivering and evaluating — in one place. Start anywhere in the lifecycle; the record grows as your activity does.</p>
        </div>
        <Link to="/new" className="btn btn--primary">+ Log an activity</Link>
      </div>

      {role === 'fse' && (
        <div className="notice notice--info" style={{ marginBottom: '1.5rem' }}>
          You’re in FSE back office mode. This is a staff member’s personal view — head to <Link to="/dashboard">Needs action</Link> for the operational dashboard.
        </div>
      )}

      {needsMe.length > 0 && (
        <section className="section" style={{ marginTop: 0 }}>
          <div className="section__head">
            <h2 className="section__title">Needs your attention</h2>
            <span className="pill-count">{needsMe.length}</span>
          </div>
          <div className="grid">
            {needsMe.map(a => <ActivityCard key={a.id} a={a} to={`/activity/${a.id}`} viewerRole={contributorRoleOf(a, me)} />)}
          </div>
        </section>
      )}

      <section className="section">
        <div className="section__head"><h2 className="section__title">In progress</h2><span className="muted small">{live.length} active</span></div>
        {live.length === 0 ? (
          <div className="empty">
            <h3>Nothing in progress yet</h3>
            <p className="muted">Log an early idea, a planned event, or something you’ve already run.</p>
            <p style={{ marginTop: '1rem' }}><Link to="/new" className="btn btn--primary">+ Log an activity</Link></p>
          </div>
        ) : (
          <div className="grid">{live.map(a => <ActivityCard key={a.id} a={a} to={`/activity/${a.id}`} viewerRole={contributorRoleOf(a, me)} />)}</div>
        )}
      </section>

      {done.length > 0 && (
        <section className="section">
          <div className="section__head"><h2 className="section__title">Closed &amp; cancelled</h2><span className="muted small">{done.length}</span></div>
          <div className="grid">{done.map(a => <ActivityCard key={a.id} a={a} to={`/activity/${a.id}`} viewerRole={contributorRoleOf(a, me)} />)}</div>
        </section>
      )}
    </div>
  );
}

export function Loading() {
  return <div className="container page"><p className="muted">Loading…</p></div>;
}
