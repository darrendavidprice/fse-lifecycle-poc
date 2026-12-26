import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { Store } from '../store';
import { useRole } from '../context/RoleContext';
import { computeAchievements, buildCvSummary } from '../lifecycle/achievements';
import { useToast } from '../components/Toast';
import { compact } from '../lib/format';
import { Loading } from './MyActivities';

/* My achievements (v0.7.0) — a functional PLACEHOLDER the Engagement
   team can react to. Everything is derived from the record set for the
   signed-in person; tiers, weights, goal thresholds and the competency
   framework are illustrative and await Faculty sign-off (backlog §A0).
   The one-page CV summary is the §4a carrot — it needs no framework. */

export function Achievements({ store }: { store: Store }) {
  const { actor } = useRole();
  const { toast } = useToast();
  const { items, priorities, frameworks, claims, collabRequests } = store;

  const ach = useMemo(() => {
    if (!items || !priorities || !frameworks || !claims) return null;
    const collabAuthored = (collabRequests ?? []).some(c => c.postedBy.email === actor.email);
    return computeAchievements(actor.email, items, priorities, frameworks[0], claims, { collabAuthored });
  }, [items, priorities, frameworks, claims, collabRequests, actor.email]);

  if (!ach || !items) return <Loading />;

  function downloadCv() {
    const md = buildCvSummary(actor.email, actor.name, ach!, items!);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `engagement-cv-${actor.email.split('@')[0]}.md`;
    document.body.appendChild(link); link.click(); link.remove();
    URL.revokeObjectURL(url);
    toast('CV summary downloaded', { tone: 'success' });
  }

  const t = ach.volume.tier;

  return (
    <div className="container page">
      <div className="page__head spread" style={{ alignItems: 'flex-start' }}>
        <div>
          <span className="eyebrow">Your engagement</span>
          <h1 className="page__title">My achievements</h1>
          <p className="page__lead">A picture of your public and civic engagement, built entirely from the records you keep — recognising breadth, reach, leadership and quality. Nothing extra to fill in.</p>
        </div>
        <button className="btn btn--primary" onClick={downloadCv}>Download CV summary</button>
      </div>

      <div className="notice notice--soft" style={{ marginBottom: '1.5rem' }}>
        <strong>Preview for feedback.</strong> The tiers, weightings, milestone targets and the competency framework are illustrative placeholders for the FSE Engagement team to shape — not final. The shape is what we’re testing. (Framework sign-off: backlog §A0.)
      </div>

      {/* Tier headline */}
      <div className="card" style={{ borderColor: 'var(--c-ink)', marginBottom: '1.5rem' }}>
        <div className="spread" style={{ alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <span className="eyebrow">Achievement tier</span>
            <h2 style={{ fontSize: 'var(--fs-700)', margin: '0.25rem 0' }}>{t.label}</h2>
            {t.next && <p className="muted small">{t.toNext} more weighted {t.toNext === 1 ? 'activity' : 'activities'} to reach <strong>{t.next}</strong>.</p>}
          </div>
          <div className="cluster" style={{ gap: '0.4rem' }}>
            {['Getting started', 'Contributor', 'Established', 'Leading', 'Faculty exemplar'].map((label, i) => (
              <span key={label} className={`tag ${i <= t.index ? 'tag--reached' : 'tag--next'}`}>{label}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Volume tiles */}
      <div className="tiles" style={{ marginBottom: '2rem' }}>
        <div className="tile"><span className="tile__label">Activities</span><span className="tile__value">{ach.volume.activities}</span><span className="tile__sub">{ach.volume.led} led · {ach.volume.verified} verified</span></div>
        <div className="tile"><span className="tile__label">Reached in person</span><span className="tile__value">{compact(ach.volume.reach.inPerson)}</span><span className="tile__sub">Attendance you’ve recorded</span></div>
        <div className="tile"><span className="tile__label">Reached online</span><span className="tile__value">{compact(ach.volume.reach.online)}</span><span className="tile__sub">Online, broadcast or print</span></div>
        <div className="tile"><span className="tile__label">Priority-audience work</span><span className="tile__value">{ach.volume.priorityActivities}</span><span className="tile__sub">Widening-participation reach</span></div>
        <div className="tile"><span className="tile__label">Milestones</span><span className="tile__value">{ach.goalsComplete}/{ach.goals.length}</span><span className="tile__sub">Big goals reached</span></div>
      </div>

      {/* Milestone goals */}
      <section className="section">
        <div className="section__head"><h2 className="section__title">Milestones</h2><span className="muted small">The kinds of engagement the Faculty most wants to grow</span></div>
        <div className="goal-grid">
          {ach.goals.map(g => (
            <div key={g.id} className={`goal${g.done ? ' goal--done' : ''}`}>
              <span className="goal__icon" aria-hidden>{g.icon}</span>
              <div className="goal__body">
                <div className="goal__head">
                  <strong>{g.label}</strong>
                  {g.done ? <span className="vbadge vbadge--verified">Achieved</span> : <span className="muted small">{g.current}/{g.target}</span>}
                </div>
                <p className="muted small" style={{ margin: '0.15rem 0 0' }}>{g.description}</p>
                {!g.done && g.target > 1 && (
                  <div className="goal__bar"><span style={{ width: `${Math.min(100, (g.current / g.target) * 100)}%` }} /></div>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Competencies */}
      <section className="section">
        <div className="section__head"><h2 className="section__title">Competencies</h2><span className="muted small">Verified against the FSE draft framework — the currency of your CV &amp; promotion case</span></div>
        <div className="rows-list">
          {ach.competencies.map(c => (
            <div key={c.dimensionId} className="comp-row">
              <div>
                <strong>{c.label}</strong>
                {c.highestLevel && <span className="vbadge vbadge--verified" style={{ marginLeft: '0.5rem' }}>{c.highestLevel}</span>}
              </div>
              <span className="muted small">
                {c.verifiedClaims > 0 ? `${c.verifiedClaims} verified` : 'None verified yet'}
                {c.selfAssertedClaims > 0 && ` · ${c.selfAssertedClaims} self-asserted`}
              </span>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: '0.75rem' }}>Verified competencies come from evidence the FSE team has confirmed against your activity records. Ask for verification from a closed record.</p>
      </section>

      <p style={{ marginTop: '2rem' }}><Link to="/" className="btn btn--ghost">Back to my activities</Link></p>
    </div>
  );
}
