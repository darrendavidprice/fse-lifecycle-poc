import { Link } from 'react-router-dom';
import type { Activity, ContributorRole } from '../data/types';
import { StageRail, StageRibbon } from './StageRail';
import { departmentLabel, activityTypeLabel } from '../data/vocabularies';
import { formatDate } from '../lib/format';
import { gateOf, evaluationOverdue, eventDateOf, needsReachConfirmation } from '../lifecycle/engine';
import { contributorRoleLabel } from '../data/vocabularies';

/** Badge showing whether an activity needs FSE attention. */
export function ApprovalBadge({ a, evalWindow = 14 }: { a: Activity; evalWindow?: number }) {
  const gate = gateOf(a);
  if (gate === 'support') return <span className="badge badge--pending">Awaiting support decision</span>;
  if (gate === 'closure') return <span className="badge badge--pending">Awaiting sign-off</span>;
  if (evaluationOverdue(a, evalWindow)) return <span className="badge badge--attention">Evaluation overdue</span>;
  if (a.supportRequested && a.approval === 'approved') return <span className="badge badge--support">Support approved</span>;
  return null;
}

export function ActivityCard({ a, to, viewerRole }: {
  a: Activity; to: string;
  /** The viewer's contributor role, when this card sits in a personal
   *  view — non-lead roles get a tag so "yours" vs "contributing" reads
   *  at a glance. */
  viewerRole?: ContributorRole;
}) {
  return (
    // aria-label: the link's content is an <article>, which the
    // accessible-name algorithm does NOT descend into — without this
    // the card is a nameless link to assistive tech (suite finding,
    // v0.5.0 run).
    <Link to={to} className="acard" aria-label={a.title}>
      <article className="card">
        <div className="acard__top">
          <h3 className="acard__title">{a.title}</h3>
          <StageRibbon stage={a.stage} />
        </div>
        <div className="cluster" style={{ gap: '0.4rem' }}>
          <ApprovalBadge a={a} />
          {viewerRole === 'led' && needsReachConfirmation(a) && <span className="badge badge--attention">Reach to confirm</span>}
          {a.priorityAudience && <span className="tag">Priority audience</span>}
          {viewerRole && viewerRole !== 'led' && <span className="tag">You: {contributorRoleLabel(viewerRole)}</span>}
        </div>
        <div className="acard__meta">
          <span>{departmentLabel(a.department)}</span>
          <span aria-hidden>·</span>
          <span>{activityTypeLabel(a.activityType)}</span>
          {eventDateOf(a) && (<><span aria-hidden>·</span><span>{formatDate(eventDateOf(a))}</span></>)}
        </div>
        <div className="acard__rail"><StageRail stage={a.stage} /></div>
      </article>
    </Link>
  );
}

export function AuditTrail({ a }: { a: Activity }) {
  const entries = [...a.audit].reverse();
  return (
    <ul className="log">
      {entries.map((e, i) => (
        <li className="log__item" key={i}>
          <span className="log__dot" aria-hidden />
          <div>
            <div className="log__action">{e.action}</div>
            <div className="log__meta">
              {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(e.at))}
              {' · '}{e.by}
            </div>
            {e.note && <div className="log__note">“{e.note}”</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EmailLog({ a }: { a: Activity }) {
  if (!a.emails.length) {
    return <p className="muted small">No notifications yet. Actions that involve the FSE team or the submitter will show a simulated message here.</p>;
  }
  const emails = [...a.emails].reverse();
  return (
    <div className="stack">
      {emails.map((m, i) => (
        <div className="envelope" key={i}>
          <div className="spread">
            <span className="envelope__subj">{m.subject}</span>
            <span className="tag">{m.channel === 'teams' ? 'Teams' : 'Email'} · simulated</span>
          </div>
          <div className="envelope__to">To: {m.to} · {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(m.at))}</div>
          <div className="envelope__body">{m.body}</div>
        </div>
      ))}
    </div>
  );
}
