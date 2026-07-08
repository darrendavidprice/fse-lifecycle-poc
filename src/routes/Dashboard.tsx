import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Store } from '../store';
import type { Activity, Stage } from '../data/types';
import { leadOf } from '../data/types';
import { STAGE_META, STAGE_ORDER, departmentLabel } from '../data/vocabularies';
import { StageChip } from '../components/StageRail';
import {
  gateOf, evaluationOverdue, eventHasPassed, eventDateOf,
  buildApprove, buildSendBack, buildRemindOverdue,
} from '../lifecycle/engine';
import {
  pendingSince, sentBackSince, sentBackNote, lastReminderAt, daysSince,
  daysInStage, byWaitingLongest, median, isStalled,
  AGEING_EMPHASIS_DAYS, SENTBACK_EMPHASIS_DAYS, STALLED_DAYS,
} from '../lifecycle/metrics';
import { api, db, isTerminal } from '../data/api';
import { useRole } from '../context/RoleContext';
import { formatDate, relative } from '../lib/format';
import { Loading } from './MyActivities';
import { useSettings } from '../lib/useSettings';

/* FSE Back Office landing. Not a live queue — a batch-review summary
   designed so most items can be DECIDED here without opening them:
   triage context on every row, oldest-first ageing with waiting-time
   emphasis, inline approve / send-back (note required) and multi-select
   batch actions, reminder actions on the overdue queue, and a tracker
   for sent-back items awaiting resubmission. All decisions go through
   the shared engine builders → transition(), so the audit trail and
   simulated notifications are identical to the detail page's. */

export function Dashboard({ store }: { store: Store }) {
  const { items, refresh } = store;
  const { actor } = useRole();
  const { evalWindow, setEvalWindow } = useSettings();
  const [busy, setBusy] = useState(false);
  if (!items) return <Loading />;

  const live = items.filter(a => !isTerminal(a));
  const supportGate = items.filter(a => gateOf(a) === 'support').sort(byWaitingLongest);
  const closureGate = items.filter(a => gateOf(a) === 'closure').sort(byWaitingLongest);
  const overdue = items.filter(a => evaluationOverdue(a, evalWindow))
    .sort((x, y) => new Date(eventDateOf(x)!).getTime() - new Date(eventDateOf(y)!).getTime());
  const sentBack = live.filter(a => a.approval === 'changes_requested')
    .sort((x, y) => new Date(sentBackSince(x)!).getTime() - new Date(sentBackSince(y)!).getTime());
  const awaitingDeliverLog = live.filter(a => a.stage === 'deliver' && eventHasPassed(a) && !a.report);
  const upcoming = live.filter(a => eventDateOf(a) && !eventHasPassed(a))
    .sort((x, y) => new Date(eventDateOf(x)!).getTime() - new Date(eventDateOf(y)!).getTime());

  const pipeline = STAGE_ORDER.filter(s => s !== 'closed').map(s => {
    const inStage = live.filter(a => a.stage === s);
    return {
      stage: s as Stage,
      count: inStage.length,
      medianDays: median(inStage.map(a => daysInStage(a))),
      stalled: inStage.filter(a => isStalled(a)).length,
    };
  });

  /** Run a batch of transitions sequentially, then refresh once. */
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try { await fn(); await refresh(); } finally { setBusy(false); }
  }
  const approveIds = (ids: string[], note?: string) => run(async () => {
    for (const id of ids) {
      const a = items!.find(x => x.id === id); if (!a) continue;
      await api.transition(id, buildApprove(a, actor.email, note));
    }
  });
  const sendBackIds = (ids: string[], note: string) => run(async () => {
    for (const id of ids) {
      const a = items!.find(x => x.id === id); if (!a) continue;
      await api.transition(id, buildSendBack(a, actor.email, note));
    }
  });
  const remindIds = (ids: string[]) => run(async () => {
    for (const id of ids) {
      const a = items!.find(x => x.id === id); if (!a) continue;
      await api.transition(id, buildRemindOverdue(a, actor.email));
    }
  });
  const resetDemo = () => run(async () => {
    if (!window.confirm('Reset ALL demo data (activities, partners, priorities, frameworks, claims) back to the seed?')) return;
    await Promise.all([
      db.activities.reset(), db.partners.reset(), db.priorities.reset(),
      db.frameworks.reset(), db.claims.reset(), db.resources.reset(),
      db.evalCores.reset(), db.collabRequests.reset(),
    ]);
  });

  return (
    <div className="container page">
      <div className="page__head spread" style={{ alignItems: 'flex-start' }}>
        <div>
          <span className="eyebrow">FSE Engagement · back office</span>
          <h1 className="page__title">Needs action</h1>
          <p className="page__lead">Your batch-review summary, oldest waiting first. Most items carry enough context to decide right here; open a record only when you need the detail.</p>
        </div>
        <div className="cluster" style={{ gap: '1rem', alignItems: 'flex-end' }}>
          <div className="field">
            <label htmlFor="evalw">Evaluation window</label>
            <select id="evalw" className="input" value={evalWindow} onChange={e => setEvalWindow(Number(e.target.value))}>
              {[7, 10, 14, 21, 30].map(n => <option key={n} value={n}>{n} days</option>)}
            </select>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={resetDemo} disabled={busy} title="Restore the illustrative seed data">Reset demo data</button>
        </div>
      </div>

      {/* Action tiles */}
      <div className="tiles">
        <ActionTile to="/activities?queue=support" label="Support requests" count={supportGate.length} sub="Awaiting a decision" />
        <ActionTile to="/activities?queue=closure" label="Evaluations to sign off" count={closureGate.length} sub="Ready to close" />
        <ActionTile to="/activities?queue=overdue" label="Overdue evaluations" count={overdue.length} sub={`Delivered > ${evalWindow} days ago`} />
        <ActionTile to="/activities?queue=deliverlog" label="Awaiting delivery notes" count={awaitingDeliverLog.length} sub="Event date has passed" />
        <ActionTile to="/activities?queue=sentback" label="Awaiting resubmission" count={sentBack.length} sub="Sent back, not yet revised" />
      </div>

      {/* Gate 1 — support decisions */}
      <DecisionQueue
        kind="support"
        title="Support requests"
        empty="No support requests waiting."
        items={supportGate}
        busy={busy}
        onApprove={approveIds}
        onSendBack={sendBackIds}
      />

      {/* Gate 2 — closure sign-off */}
      <DecisionQueue
        kind="closure"
        title="Evaluations ready to sign off"
        empty="Nothing waiting for sign-off."
        items={closureGate}
        busy={busy}
        onApprove={approveIds}
        onSendBack={sendBackIds}
      />

      {/* Overdue evaluations — chase the lead */}
      {overdue.length > 0 && (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">Slipping — overdue evaluations</h2>
            <span className="cluster" style={{ gap: '0.75rem' }}>
              <span className="pill-count">{overdue.length}</span>
              <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => remindIds(overdue.map(a => a.id))}>
                Send reminder to all
              </button>
            </span>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Activity</th><th>Department</th><th>Stage</th><th>Delivered</th><th>Last reminded</th><th></th></tr></thead>
              <tbody>
                {overdue.map(a => {
                  const reminded = lastReminderAt(a);
                  return (
                    <tr key={a.id}>
                      <td>
                        <Link to={`/activity/${a.id}`}>{a.title}</Link>
                        <span className="row-sub">Led by {leadOf(a).name}</span>
                      </td>
                      <td>{departmentLabel(a.department)}</td>
                      <td><StageChip stage={a.stage} /></td>
                      <td><WaitChip days={daysSince(eventDateOf(a))} suffix=" ago" hotAfter={evalWindow} /> <span className="muted small">{formatDate(eventDateOf(a))}</span></td>
                      <td className="muted small">{reminded ? relative(reminded) : 'Never'}</td>
                      <td><button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => remindIds([a.id])}>Send reminder</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: '0.5rem' }}>Reminders are simulated: logged on the record and shown in its Notifications panel, addressed to the lead.</p>
        </section>
      )}

      {/* Awaiting resubmission — sent back, no revision yet */}
      {sentBack.length > 0 && (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">Awaiting resubmission</h2>
            <span className="pill-count" style={{ background: 'var(--c-purple)' }}>{sentBack.length}</span>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Activity</th><th>Department</th><th>Stage</th><th>What was asked</th><th>Sent back</th><th></th></tr></thead>
              <tbody>
                {sentBack.map(a => (
                  <tr key={a.id}>
                    <td>
                      <Link to={`/activity/${a.id}`}>{a.title}</Link>
                      <span className="row-sub">Led by {leadOf(a).name}</span>
                    </td>
                    <td>{departmentLabel(a.department)}</td>
                    <td><StageChip stage={a.stage} /></td>
                    <td className="snippet" title={sentBackNote(a)}>{sentBackNote(a) ? `“${sentBackNote(a)}”` : '—'}</td>
                    <td><WaitChip days={daysSince(sentBackSince(a))} suffix=" ago" hotAfter={SENTBACK_EMPHASIS_DAYS} /></td>
                    <td><Link to={`/activity/${a.id}`} className="btn btn--ghost btn--sm">Review</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: '0.5rem' }}>These sit with the submitter. If one has waited too long, open it — a resubmission nudge action is on the backlog.</p>
        </section>
      )}

      {/* Pipeline snapshot */}
      <section className="section">
        <div className="section__head"><h2 className="section__title">Pipeline</h2><Link to="/activities" className="small">Open all activities →</Link></div>
        <div className="tiles">
          {pipeline.map(p => (
            <Link key={p.stage} to={`/activities?stage=${p.stage}`} className="tile tile--clickable" data-stage={p.stage}>
              <span className="tile__label"><span className="stage-chip__dot" style={{ background: 'var(--stage)' }} aria-hidden /> {STAGE_META[p.stage].label}</span>
              <span className="tile__value">{p.count}</span>
              <span className="tile__sub">
                {p.count === 0 ? 'in progress'
                  : `median ${Math.round(p.medianDays ?? 0)}d in stage${p.stalled > 0 ? ` · ${p.stalled} stalled` : ''}`}
              </span>
            </Link>
          ))}
        </div>
        <p className="muted small" style={{ marginTop: '0.5rem' }}>Stalled = in the same stage for more than {STALLED_DAYS} days.</p>
      </section>

      {/* Upcoming */}
      {upcoming.length > 0 && (
        <section className="section">
          <div className="section__head"><h2 className="section__title">Coming up</h2></div>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Activity</th><th>Department</th><th>Stage</th><th>Event date</th><th>When</th></tr></thead>
              <tbody>
                {upcoming.slice(0, 8).map(a => (
                  <tr key={a.id}>
                    <td><Link to={`/activity/${a.id}`}>{a.title}</Link></td>
                    <td>{departmentLabel(a.department)}</td>
                    <td><StageChip stage={a.stage} /></td>
                    <td>{formatDate(eventDateOf(a))}</td>
                    <td className="muted">{relative(eventDateOf(a))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/* ---------------- Decision queue (Gate 1 / Gate 2) ---------------- */

/** A batch-reviewable decision queue: triage context per row, waiting
 *  time (oldest first, emphasised past the threshold), inline approve /
 *  send-back with the required note, and multi-select batch actions.
 *  `kind` selects the triage columns: support rows show what's being
 *  asked and the stage being left; closure rows show compliance and
 *  whether delivery actuals were logged. */
function DecisionQueue({ kind, title, empty, items, busy, onApprove, onSendBack }: {
  kind: 'support' | 'closure';
  title: string; empty: string; items: Activity[]; busy: boolean;
  onApprove: (ids: string[], note?: string) => void;
  onSendBack: (ids: string[], note: string) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [noteFor, setNoteFor] = useState<string | null>(null); // an activity id, or 'batch'
  const [note, setNote] = useState('');

  // Selection can go stale after a batch acts — keep only ids still queued.
  const present = new Set(items.map(a => a.id));
  const sel = new Set([...selected].filter(id => present.has(id)));

  function toggle(id: string) {
    const next = new Set(sel);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  }
  function toggleAll() {
    setSelected(sel.size === items.length ? new Set() : new Set(items.map(a => a.id)));
  }
  function openNote(target: string) { setNoteFor(target); setNote(''); }
  function confirmSendBack() {
    if (!note.trim()) { alert('Add a short note so the submitter knows what to change.'); return; }
    const ids = noteFor === 'batch' ? [...sel] : [noteFor!];
    onSendBack(ids, note);
    setNoteFor(null); setNote(''); setSelected(new Set());
  }
  function approve(ids: string[]) {
    onApprove(ids);
    setSelected(new Set());
    if (noteFor && ids.includes(noteFor)) setNoteFor(null);
  }

  const cols = kind === 'support' ? 6 : 7;

  return (
    <section className="section">
      <div className="section__head">
        <h2 className="section__title">{title}</h2>
        {items.length > 0 && <span className="pill-count" style={{ background: 'var(--c-purple)' }}>{items.length}</span>}
      </div>

      {items.length === 0 ? <div className="empty"><p className="muted">{empty}</p></div> : (
        <div className="table-wrap">
          {/* Batch bar */}
          {sel.size > 0 && (
            <div className="batchbar">
              <strong>{sel.size} selected</strong>
              <span className="cluster" style={{ gap: '0.5rem' }}>
                <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => approve([...sel])}>
                  {kind === 'closure' ? `Approve & close ${sel.size}` : `Approve ${sel.size}`}
                </button>
                <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => openNote('batch')}>Send back…</button>
                <button className="btn btn--ghost btn--sm" onClick={() => setSelected(new Set())}>Clear</button>
              </span>
            </div>
          )}
          {noteFor === 'batch' && (
            <div className="batchbar batchbar--note">
              <span className="small">One note goes to all {sel.size} leads:</span>
              <textarea className="input" rows={2} autoFocus placeholder="What needs to change before these can proceed?" value={note} onChange={e => setNote(e.target.value)} />
              <span className="cluster" style={{ gap: '0.5rem' }}>
                <button className="btn btn--primary btn--sm" disabled={busy} onClick={confirmSendBack}>Send back {sel.size}</button>
                <button className="btn btn--ghost btn--sm" onClick={() => setNoteFor(null)}>Cancel</button>
              </span>
            </div>
          )}

          <table className="data">
            <thead>
              <tr>
                <th style={{ width: '2rem' }}>
                  <input type="checkbox" aria-label="Select all" checked={sel.size === items.length && items.length > 0} onChange={toggleAll} />
                </th>
                <th>Activity</th>
                <th>Department</th>
                {kind === 'support'
                  ? <th>Leaving</th>
                  : <><th>Compliance</th><th>Actuals</th></>}
                <th>Waiting</th>
                <th style={{ width: '14rem' }}></th>
              </tr>
            </thead>
            <tbody>
              {items.map(a => (
                <QueueRow key={a.id} a={a} kind={kind} busy={busy}
                  checked={sel.has(a.id)} onToggle={() => toggle(a.id)}
                  onApprove={() => approve([a.id])}
                  sendingBack={noteFor === a.id}
                  onOpenSendBack={() => openNote(a.id)}
                  onCancelSendBack={() => setNoteFor(null)}
                  note={note} setNote={setNote} onConfirmSendBack={confirmSendBack}
                  cols={cols}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function QueueRow({ a, kind, busy, checked, onToggle, onApprove, sendingBack, onOpenSendBack, onCancelSendBack, note, setNote, onConfirmSendBack, cols }: {
  a: Activity; kind: 'support' | 'closure'; busy: boolean;
  checked: boolean; onToggle: () => void; onApprove: () => void;
  sendingBack: boolean; onOpenSendBack: () => void; onCancelSendBack: () => void;
  note: string; setNote: (s: string) => void; onConfirmSendBack: () => void;
  cols: number;
}) {
  const waitingDays = daysSince(pendingSince(a));
  return (
    <>
      <tr>
        <td><input type="checkbox" aria-label={`Select ${a.title}`} checked={checked} onChange={onToggle} /></td>
        <td>
          <Link to={`/activity/${a.id}`}>{a.title}</Link>
          {a.priorityAudience && <> <span className="tag">Priority</span></>}
          <span className="row-sub">
            Led by {leadOf(a).name}
            {kind === 'support' && a.supportDetails && <> — <span className="snippet" title={a.supportDetails}>“{a.supportDetails}”</span></>}
          </span>
        </td>
        <td>{departmentLabel(a.department)}</td>
        {kind === 'support' ? (
          <td><StageChip stage={a.stage} /></td>
        ) : (
          <>
            <td>
              <span className="cluster" style={{ gap: '0.25rem' }}>
                <CChip ok={!!a.plan?.healthSafetyConfirmed} label="H&S" />
                <CChip ok={!!a.plan?.riskAssessmentConfirmed} label="RA" />
                <CChip ok={!!a.plan?.accessibilityConfirmed} label="Access" />
              </span>
            </td>
            <td>
              <span className="cluster" style={{ gap: '0.25rem' }}>
                <CChip ok={a.deliver?.attendance !== undefined} label="Attendance" />
                <CChip ok={a.deliver?.actualReach !== undefined} label="Reach" />
              </span>
            </td>
          </>
        )}
        <td><WaitChip days={waitingDays} hotAfter={AGEING_EMPHASIS_DAYS} /></td>
        <td>
          <span className="cluster" style={{ gap: '0.35rem', justifyContent: 'flex-end' }}>
            <button className="btn btn--primary btn--sm" disabled={busy} onClick={onApprove}>
              {kind === 'closure' ? 'Approve & close' : 'Approve'}
            </button>
            <button className="btn btn--ghost btn--sm" disabled={busy} onClick={sendingBack ? onCancelSendBack : onOpenSendBack}>Send back</button>
            <Link to={`/activity/${a.id}`} className="btn btn--ghost btn--sm">Open</Link>
          </span>
        </td>
      </tr>
      {sendingBack && (
        <tr className="notrow">
          <td colSpan={cols}>
            <div className="cluster" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
              <textarea className="input" rows={2} autoFocus style={{ flex: 1 }}
                placeholder={`Note to ${leadOf(a).name} — what needs to change? (required)`}
                value={note} onChange={e => setNote(e.target.value)} />
              <button className="btn btn--primary btn--sm" disabled={busy} onClick={onConfirmSendBack}>Send back</button>
              <button className="btn btn--ghost btn--sm" onClick={onCancelSendBack}>Cancel</button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/* ---------------- Small display atoms ---------------- */

function ActionTile({ to, label, count, sub }: { to: string; label: string; count: number; sub: string }) {
  const attention = count > 0;
  return (
    <Link to={to} className={`tile tile--clickable${attention ? ' tile--action' : ''}`}>
      <span className="tile__label">{label}</span>
      <span className={`tile__value${attention ? ' tile__value--attention' : ''}`}>{count}</span>
      <span className="tile__sub">{sub}</span>
    </Link>
  );
}

/** Waiting-time chip: "12d", turning hot past the threshold. */
function WaitChip({ days, hotAfter, suffix = '' }: { days: number | null; hotAfter: number; suffix?: string }) {
  if (days === null) return <span className="muted small">—</span>;
  const hot = days > hotAfter;
  return (
    <span className={`wait-chip${hot ? ' wait-chip--hot' : ''}`} title={hot ? `Waiting more than ${hotAfter} days` : undefined}>
      {days}d{suffix}
    </span>
  );
}

/** Compliance / completeness mini-chip: tick when present. */
function CChip({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`cchip ${ok ? 'cchip--ok' : 'cchip--miss'}`} title={`${label}: ${ok ? 'confirmed' : 'not confirmed'}`}>{ok ? '✓' : '·'} {label}</span>;
}
