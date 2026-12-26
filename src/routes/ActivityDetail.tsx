import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import type { Store } from '../store';
import type { Activity, Stage, PlanBlock, DeliverBlock, ReportBlock, ScopingBlock, Contributor, ContributorRole, Person, Resource, EvaluationCoreSet, EvaluationPlan, EvaluationQuestion, EvaluationQuestionKind, EvaluationResponse, HeatChecklist } from '../data/types';
import { leadOf } from '../data/types';
import { resourcesFor } from '../lifecycle/guidance';
import { STAGE_META, STAGE_ORDER, departmentLabel, activityTypeLabel, contributorRoleLabel, deliverProfile, CONTRIBUTOR_ROLES } from '../data/vocabularies';
import { PersonPicker } from '../components/PersonPicker';
import { StageRailTabs, StageChip } from '../components/StageRail';
import { useToast } from '../components/Toast';
import { AuditTrail, EmailLog, ApprovalBadge } from '../components/ActivityCard';
import { useRole } from '../context/RoleContext';
import { api } from '../data/api';
import { formatDate, hoursHint } from '../lib/format';
import {
  nextStage, needsApprovalToAdvance, planComplianceComplete, eventHasPassed,
  submitterActions, fseActions, evaluationOverdue, isVerified, ACTIONS,
  buildSubmitForSupport, buildSubmitForClosure, buildCloseSelf, buildRequestVerification,
  buildApprove, buildVerify, buildSendBack, buildConfirmReach, needsReachConfirmation,
} from '../lifecycle/engine';
import { Loading } from './MyActivities';

/* The heart of the app: one record, all stages. A submitter edits the
   stage data and moves the activity forward (auto or via a support
   request); FSE approves/sends back at the gates. Everything writes to
   the audit trail and logs simulated emails. Closed records are locked. */

export function ActivityDetail({ store }: { store: Store }) {
  const { id } = useParams();
  const nav = useNavigate();
  const { actor, isFSE } = useRole();
  const [a, setA] = useState<Activity | null | undefined>(undefined);
  const [tab, setTab] = useState<Stage>('scoping');
  // Dirty-guard: an editor with unsaved local state raises this; a tab
  // switch while dirty is intercepted rather than silently dropping it.
  const [dirty, setDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<Stage | null>(null);

  useEffect(() => { if (id) void api.get(id).then(x => { setA(x ?? null); if (x) setTab(currentEditableStage(x)); }); }, [id]);

  if (a === undefined) return <Loading />;
  if (a === null) return <div className="container page"><div className="empty"><h3>Activity not found</h3><Link to="/" className="btn btn--ghost">Back to my activities</Link></div></div>;

  const locked = a.stage === 'closed' || a.stage === 'cancelled';
  // Which stage tabs can be opened (all reached live stages; 'closed'
  // shows on the rail as progress but isn't a content tab).
  const reachable: Stage[] = STAGE_ORDER.filter(s =>
    s !== 'closed' && s !== 'cancelled' && (stageReached(a!, s) || canEditStage(a!, s)));

  function requestTab(s: Stage) {
    if (s === tab) return;
    if (dirty) { setPendingTab(s); return; }
    setTab(s);
  }
  function discardAndSwitch() {
    setDirty(false);
    if (pendingTab) { setTab(pendingTab); setPendingTab(null); }
  }

  async function mutate(fn: () => Promise<Activity>) {
    const updated = await fn();
    setDirty(false);
    setPendingTab(null);
    // Suite finding (S5, v0.5.0): when an action moves the record to a
    // new LIVE stage, the visible editor follows it — otherwise "Move
    // to Report & evaluate" leaves the submitter staring at the
    // Deliver form. Terminal moves (close, cancel) keep the current
    // tab: the record just locked, jumping the view away is jarring.
    if (a && updated.stage !== a.stage
      && updated.stage !== 'closed' && updated.stage !== 'cancelled') {
      setTab(currentEditableStage(updated));
    }
    setA(updated);
    await store.refresh();
  }

  async function saveBlock(patch: Partial<Activity>) {
    setDirty(false);
    await mutate(() => api.update(a!.id, patch));
  }

  return (
    <div className="container page">
      <div className="page__head">
        <div className="cluster" style={{ marginBottom: '0.75rem' }}>
          <Link to={isFSE ? '/activities' : '/'} className="small muted">← {isFSE ? 'All activities' : 'My activities'}</Link>
        </div>
        <div className="spread" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="cluster" style={{ gap: '0.5rem', marginBottom: '0.5rem' }}>
              <StageChip stage={a.stage} solid />
              <ApprovalBadge a={a} />
              {a.stage === 'closed' && (isVerified(a)
                ? <span className="vbadge vbadge--verified">Verified · FSE</span>
                : <span className="vbadge vbadge--self">Self-reported</span>)}
              {a.priorityAudience && <span className="tag">Priority audience</span>}
            </div>
            <h1 className="page__title" style={{ fontSize: 'var(--fs-800)' }}>{a.title}</h1>
            <p className="muted small" style={{ marginTop: '0.5rem' }}>
              {departmentLabel(a.department)} · {activityTypeLabel(a.activityType)} · led by {leadOf(a).name}
            </p>
          </div>
        </div>
        {/* The rail IS the tab control (v0.7.0): one spine for progress,
            navigation and identity. Colour = record position; outline =
            viewed tab; stages ahead are disabled. */}
        <div style={{ marginTop: '1.5rem', maxWidth: '760px' }}>
          <StageRailTabs stage={a.stage} active={tab} reachable={reachable} onSelect={requestTab} />
        </div>
      </div>

      {/* Dirty-guard: intercept a tab switch that would drop unsaved edits */}
      {pendingTab && (
        <div className="noterow" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <span style={{ fontWeight: 700 }}>You have unsaved changes on the {STAGE_META[tab].label} tab.</span>
          <span className="cluster" style={{ gap: '0.4rem' }}>
            <button className="btn btn--ghost btn--sm" onClick={discardAndSwitch}>Discard &amp; switch</button>
            <button className="btn btn--primary btn--sm" onClick={() => setPendingTab(null)}>Keep editing</button>
          </span>
        </div>
      )}

      {/* Action bar — role aware */}
      <ActionBar a={a} isFSE={isFSE} actorEmail={actor.email} onAction={mutate} nav={nav} />

      {/* v6: an earlier reach figure the lead still has to split */}
      {needsReachConfirmation(a) && <ReachConfirm key={a.id} a={a} actorEmail={actor.email} onAction={mutate} />}

      {/* Who + with whom (v2: contributors and partner organisations) */}
      <PeoplePanel a={a} store={store} locked={locked} actorEmail={actor.email} onAction={mutate} />

      <div className="form__row" style={{ gridTemplateColumns: 'minmax(0, 1fr)', gap: '2rem', marginTop: '2rem' }}>
        <div>
          <div className="detail-grid">
            <div>
              {tab === 'scoping' && <ScopingEditor a={a} locked={locked} onSave={saveBlock} onDirty={setDirty} />}
              {tab === 'plan' && <PlanEditor a={a} locked={locked} onSave={saveBlock} onDirty={setDirty} coreSets={store.evalCores ?? []} />}
              {tab === 'deliver' && <DeliverEditor a={a} locked={locked} onSave={saveBlock} onDirty={setDirty} />}
              {tab === 'report' && <ReportEditor a={a} locked={locked} onSave={saveBlock} onDirty={setDirty} />}
            </div>
            {(tab === 'scoping' || tab === 'plan' || tab === 'deliver' || tab === 'report') && (
              <GuidancePanel key={tab} a={a} stage={tab} resources={store.resources ?? []} />
            )}
          </div>
        </div>

        {/* History + notifications */}
        <div className="form__row" style={{ gap: '2rem' }}>
          <div className="card">
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '1rem' }}>History</h3>
            <AuditTrail a={a} />
          </div>
          <div className="card">
            <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '1rem' }}>Notifications</h3>
            <EmailLog a={a} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Action bar ---------------- */

function ActionBar({ a, isFSE, actorEmail, onAction, nav }: {
  a: Activity; isFSE: boolean; actorEmail: string;
  onAction: (fn: () => Promise<Activity>) => Promise<void>;
  nav: ReturnType<typeof useNavigate>;
}) {
  const { toast } = useToast();
  const [note, setNote] = useState('');
  const [noteMode, setNoteMode] = useState<null | 'cancel' | 'sendback'>(null);
  const [noteErr, setNoteErr] = useState(false);
  const actions = isFSE ? fseActions(a) : submitterActions(a);

  const reopenTransition = () => api.transition(a.id, { toStage: 'report', approval: 'not_required', action: ACTIONS.reopened, by: actorEmail });
  const undoReopen = () => { void onAction(reopenTransition); };

  // Terminal records (closed / cancelled): status line + FSE verify/reopen
  // and submitter request-verification.
  if (a.stage === 'closed' || a.stage === 'cancelled') {
    return (
      <div className="notice notice--info spread" style={{ alignItems: 'center' }}>
        <span>
          {a.stage === 'cancelled' ? 'This activity was cancelled. ' : (isVerified(a)
            ? 'Closed and verified by the FSE team — it counts towards statutory reporting. '
            : 'Closed as self-reported. It counts as activity; request FSE verification to make it count for statutory returns. ')}
          {a.cancelReason && <em>{a.cancelReason}</em>}
        </span>
        <span className="cluster" style={{ gap: '0.4rem' }}>
          {!isFSE && actions.includes('request_verification') && (
            <button className="btn btn--primary btn--sm" onClick={() => run(() => api.transition(a.id, buildRequestVerification(a, actorEmail)), 'Sent to the FSE team for verification')}>Request FSE verification</button>
          )}
          {isFSE && actions.includes('verify') && (
            <button className="btn btn--stage btn--sm" data-stage="closed" style={{ background: 'var(--stage)' }} onClick={() => run(() => api.transition(a.id, buildVerify(a, actorEmail)), 'Verified — now counts for statutory reporting')}>Verify</button>
          )}
          {isFSE && actions.includes('reopen') && (
            <button className="btn btn--ghost btn--sm" onClick={() => run(reopenTransition, 'Reopened — back at Report')}>Reopen</button>
          )}
        </span>
      </div>
    );
  }

  async function run(fn: () => Promise<Activity>, message: string, undo?: () => void) {
    await onAction(fn);
    toast(message, undo ? { tone: 'success', undo } : { tone: 'success' });
  }

  // Submitter transitions — all through the shared engine builders.
  async function advance() {
    const ns = nextStage(a.stage)!;
    await run(() => api.transition(a.id, {
      toStage: ns, action: `${ACTIONS.advancedPrefix}${STAGE_META[ns].label}`, by: actorEmail,
    }), `Moved to ${STAGE_META[ns].label}`);
  }
  const submitForSupport = () => run(() => api.transition(a.id, buildSubmitForSupport(a, actorEmail)), 'Sent to the FSE team for a support decision');
  const submitForClosure = () => run(() => api.transition(a.id, buildSubmitForClosure(a, actorEmail)), 'Submitted for FSE sign-off');
  const closeSelf = () => run(() => api.transition(a.id, buildCloseSelf(a, actorEmail)), 'Closed — self-reported', undoReopen);

  function openNote(mode: 'cancel' | 'sendback') { setNoteMode(mode); setNote(''); setNoteErr(false); }
  async function confirmNote() {
    if (!note.trim()) { setNoteErr(true); return; }
    if (noteMode === 'cancel') {
      await run(() => api.transition(a.id, {
        toStage: 'cancelled', approval: 'not_required', action: ACTIONS.cancelled, by: actorEmail,
        note: note.trim(), patch: { cancelReason: note.trim() },
      }), 'Record cancelled');
      setNoteMode(null);
      nav(isFSE ? '/activities' : '/');
      return;
    }
    if (noteMode === 'sendback') {
      await run(() => api.transition(a.id, buildSendBack(a, actorEmail, note)), 'Sent back to the submitter');
      setNoteMode(null); setNote('');
    }
  }

  // FSE gate decisions.
  async function approve() {
    const closing = a.stage === 'report';
    await run(() => api.transition(a.id, buildApprove(a, actorEmail, undefined)),
      closing ? 'Approved, verified & closed' : 'Support approved — advanced',
      closing ? undoReopen : undefined);
  }

  const noteRow = noteMode && (
    <div className={`noterow${noteErr ? ' noterow--invalid' : ''}`}>
      <label htmlFor="note-ta">{noteMode === 'cancel' ? 'Why is this being cancelled?' : 'What should the submitter change?'}</label>
      <textarea id="note-ta" className="input" value={note} onChange={e => { setNote(e.target.value); if (e.target.value.trim()) setNoteErr(false); }} />
      <span className="err">A short note is required.</span>
      <div className="cluster">
        <button className="btn btn--primary btn--sm" onClick={confirmNote}>{noteMode === 'cancel' ? 'Confirm cancellation' : 'Send back'}</button>
        <button className="btn btn--ghost btn--sm" onClick={() => setNoteMode(null)}>Keep editing</button>
      </div>
    </div>
  );

  return (
    <div className="card" data-stage={a.stage}>
      {isFSE && a.approval === 'pending' ? (
        <div className="stack">
          <div>
            <strong>This activity is waiting for {a.stage === 'report' ? 'sign-off to close' : 'a support decision'}.</strong>
            {a.supportDetails && a.stage !== 'report' && <p className="small muted" style={{ marginTop: '0.25rem' }}>Requested: {a.supportDetails}</p>}
          </div>
          {noteRow}
          {!noteMode && (
            <div className="cluster">
              <button className="btn btn--stage" data-stage={a.stage} style={{ background: 'var(--stage)' }} onClick={approve}>
                {a.stage === 'report' ? 'Approve, verify & close' : 'Approve support'}
              </button>
              <button className="btn btn--ghost" onClick={() => openNote('sendback')}>Send back for changes</button>
            </div>
          )}
        </div>
      ) : noteMode ? noteRow : (
        <div className="spread">
          <div>
            <strong>{nextStepLabel(a, isFSE)}</strong>
            <p className="small muted" style={{ marginTop: '0.25rem' }}>{nextStepHint(a)}</p>
          </div>
          <div className="cluster">
            {!isFSE && actions.includes('advance') && <button className="btn btn--stage" data-stage={a.stage} style={{ background: 'var(--stage)' }} onClick={advance}>Move to {STAGE_META[nextStage(a.stage)!].label}</button>}
            {!isFSE && actions.includes('submit_for_support') && <button className="btn btn--primary" onClick={submitForSupport}>Request support &amp; continue</button>}
            {!isFSE && actions.includes('submit_for_closure') && <button className="btn btn--primary" onClick={submitForClosure}>Submit for sign-off</button>}
            {!isFSE && actions.includes('close_self') && <button className="btn btn--stage" data-stage={a.stage} style={{ background: 'var(--stage)' }} onClick={closeSelf}>Close record</button>}
            {actions.includes('cancel') && <button className="btn btn--danger btn--sm" onClick={() => openNote('cancel')}>Cancel</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function nextStepLabel(a: Activity, isFSE: boolean): string {
  if (isFSE) return 'No decision needed from you right now.';
  if (a.approval === 'changes_requested') return 'Sent back for changes — update and resubmit.';
  // Suite finding (S2, v0.5.0): while pending, the old wording implied
  // the request hadn't gone yet. Say what's actually happening.
  if (a.approval === 'pending') {
    return a.stage === 'report'
      ? 'Submitted — waiting for FSE sign-off to close.'
      : 'Waiting for the FSE team’s support decision.';
  }
  if (a.stage === 'report') return a.supportRequested
    ? 'Ready to close? Submit your evaluation for FSE sign-off.'
    : 'Ready to close? Close it yourself — it counts as self-reported. You can ask FSE to verify it afterwards.';
  if (needsApprovalToAdvance(a)) return 'This needs FSE support, so it’ll go for a quick review.';
  return `Ready to move to ${STAGE_META[nextStage(a.stage)!].label}.`;
}
function nextStepHint(a: Activity): string {
  if (a.approval === 'pending') return 'The FSE team has been notified. You can keep editing this stage, or cancel — everything else waits for their decision.';
  if (a.stage === 'plan' && !planComplianceComplete(a)) return 'Tip: confirm health & safety, risk assessment and accessibility in the Plan tab before you move on.';
  if (a.stage === 'deliver' && eventHasPassed(a)) return 'Your event date has passed — add what happened in the Deliver tab.';
  if (evaluationOverdue(a, 14)) return 'Evaluation is overdue. A short write-up keeps the record reportable.';
  return 'You can keep editing the stage details below at any time.';
}

/* ---------------- Earlier reach figure (v6) ---------------- */

/** One figure used to cover everyone reached. Where the migration could
 *  not tell what it meant, the lead says. The difference is shown as a
 *  prompt, never filled in: it may include people who were not online. */
function ReachConfirm({ a, actorEmail, onAction }: {
  a: Activity; actorEmail: string;
  onAction: (fn: () => Promise<Activity>) => Promise<void>;
}) {
  const { toast } = useToast();
  const [inPerson, setInPerson] = useState('');
  const [online, setOnline] = useState('');
  const [err, setErr] = useState('');
  const n = (x: number) => x.toLocaleString('en-GB');
  const figure = a.deliver!.legacyReach!;
  const attendance = a.deliver!.attendance;
  const isLead = leadOf(a).email === actorEmail;
  const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

  async function confirm() {
    let change;
    try { change = buildConfirmReach(a, actorEmail, { inPerson: num(inPerson), online: num(online) }); }
    catch (e) { setErr((e as Error).message); return; }
    await onAction(() => api.transition(a.id, change));
    toast('Reach figures confirmed', { tone: 'success' });
  }

  return (
    <section className={`noterow${err ? ' noterow--invalid' : ''}`} aria-label="Confirm the reach figures" style={{ marginTop: '1rem' }}>
      <strong>Reach needs confirming</strong>
      <p className="small">
        This record holds an earlier reach figure of {n(figure)}
        {attendance !== undefined ? ` and an attendance of ${n(attendance)}` : ' and no attendance'}.
        In person and online are now recorded separately
        {attendance !== undefined && figure > attendance && <>, and we can’t tell whether the other {n(figure - attendance)} were online</>}.
        {' '}Until it’s confirmed, the earlier figure isn’t counted.
      </p>
      {isLead ? (
        <>
          <div className="cluster" style={{ alignItems: 'flex-end' }}>
            {attendance === undefined && (
              <div className="field"><label htmlFor="rc-inperson">People reached in person</label>
                <input id="rc-inperson" type="number" min="0" className="input" value={inPerson} aria-invalid={!!err} aria-describedby={err ? 'rc-err' : undefined} onChange={e => { setInPerson(e.target.value); setErr(''); }} /></div>
            )}
            <div className="field"><label htmlFor="rc-online">People reached online</label>
              <input id="rc-online" type="number" min="0" className="input" value={online} aria-invalid={!!err} aria-describedby={err ? 'rc-err' : undefined} onChange={e => { setOnline(e.target.value); setErr(''); }} /></div>
            <button className="btn btn--primary btn--sm" onClick={() => void confirm()}>Confirm reach</button>
          </div>
          <span className="err" id="rc-err" role="alert">{err}</span>
          <p className="form__hint">Enter 0 if there was no online audience. Broadcast and print count as online. This is added to the record’s history{a.stage === 'closed' ? ' and doesn’t reopen it' : ''}.</p>
        </>
      ) : <p className="small">{leadOf(a).name}, who leads this activity, needs to confirm it.</p>}
    </section>
  );
}

/* ---------------- Contributors + partners ---------------- */

function PeoplePanel({ a, store, locked, actorEmail, onAction }: {
  a: Activity; store: Store; locked: boolean; actorEmail: string;
  onAction: (fn: () => Promise<Activity>) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const { actor } = useRole();

  const partners = (store.partners ?? []).filter(p => a.partnerIds.includes(p.id));

  // Contributor changes go through transition() so they land in the
  // audit trail — being named on a record is personal data about that
  // colleague, and the history should show who added whom, when.
  // People are added by @manchester.ac.uk address (the future SSO
  // identity key); the display name is editable.
  async function add(px: Person, role: ContributorRole) {
    const contributors: Contributor[] = [...a.contributors, { person: px, role }];
    await onAction(() => api.transition(a.id, {
      action: `Added contributor ${px.name} (${contributorRoleLabel(role)})`,
      by: actorEmail, patch: { contributors },
    }));
    setAdding(false);
  }
  async function remove(email: string) {
    const px = a.contributors.find(c => c.person.email === email);
    if (!px || px.role === 'led') return; // the lead can't be removed here
    // Removing a colleague changes personal data about them — confirm
    // it, and audit it (below), so it's never a silent one-click loss.
    if (!window.confirm(`Remove ${px.person.name} from this activity? This also removes it from their engagement record.`)) return;
    const contributors = a.contributors.filter(c => c.person.email !== email);
    await onAction(() => api.transition(a.id, {
      action: `Removed contributor ${px.person.name}`,
      by: actorEmail, patch: { contributors },
    }));
  }
  // Changing a contributor's role goes through transition() with its
  // own audit line — the involvement it records drives accreditation
  // credit, so the change belongs in the history.
  async function changeRole(email: string, role: ContributorRole) {
    const px = a.contributors.find(c => c.person.email === email);
    if (!px || px.role === 'led' || px.role === role) return; // lead role is fixed here
    const contributors = a.contributors.map(c =>
      c.person.email === email ? { ...c, role } : c);
    await onAction(() => api.transition(a.id, {
      action: `Changed ${px.person.name}'s role to ${contributorRoleLabel(role)}`,
      by: actorEmail, patch: { contributors },
    }));
  }

  return (
    <div className="card" style={{ marginTop: '1rem' }}>
      <div className="form__row" style={{ gap: '2rem' }}>
        <div>
          <span className="flabel">People</span>
          <div className="chips" style={{ marginTop: '0.5rem', alignItems: 'center' }}>
            {a.contributors.map(c => (
              c.role === 'led' || locked ? (
                <span key={c.person.email} className="chip-toggle" aria-pressed={c.role === 'led'} style={{ cursor: 'default' }}>
                  {c.person.name} · {contributorRoleLabel(c.role)}
                </span>
              ) : (
                <span key={c.person.email} className="chip-toggle" style={{ cursor: 'default', gap: '0.35rem' }}>
                  {c.person.name} ·
                  <select
                    className="input" aria-label={`${c.person.name}'s role`}
                    value={c.role}
                    onChange={e => changeRole(c.person.email, e.target.value as ContributorRole)}
                    style={{ height: 'auto', padding: '0 0.2rem', border: 0, background: 'transparent', font: 'inherit', color: 'inherit', maxWidth: '130px' }}
                  >
                    {CONTRIBUTOR_ROLES.filter(r => r.id !== 'led').map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                  <button type="button" className="chip-x" aria-label={`Remove ${c.person.name}`} onClick={() => remove(c.person.email)} style={{ background: 'none', border: 0, cursor: 'pointer', marginLeft: '0.15rem' }}>✕</button>
                </span>
              )
            ))}
            {!locked && !adding && <button type="button" className="chip-toggle" onClick={() => setAdding(true)}>+ Add person</button>}
          </div>
          {adding && (
            <div style={{ marginTop: '0.6rem' }}>
              <PersonPicker
                items={store.items ?? []}
                myEmail={actor.email}
                exclude={a.contributors.map(c => c.person.email)}
                onAdd={add}
              />
              <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: '0.4rem' }} onClick={() => setAdding(false)}>Done</button>
            </div>
          )}
          <p className="form__hint" style={{ marginTop: '0.5rem' }}>Colleagues you add are recorded on this activity and it appears in their engagement history.</p>
        </div>
        <div>
          <span className="flabel">Partner organisations</span>
          <div className="chips" style={{ marginTop: '0.5rem' }}>
            {partners.length === 0 && <span className="muted small">None linked{a.scoping?.partners ? ` — mentioned in scoping: “${a.scoping.partners}”` : ''}.</span>}
            {partners.map(px => <span key={px.id} className="chip-toggle" style={{ cursor: 'default' }}>{px.name}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Stage editors ---------------- */

function EditorShell({ stage, children, subtitle }: { stage: Stage; children: React.ReactNode; subtitle?: string }) {
  return (
    <div className="stage-panel" data-stage={stage}>
      <div className="stage-panel__head">
        <StageChip stage={stage} solid />
        {subtitle && <span className="muted small">{subtitle}</span>}
      </div>
      <div className="stage-panel__body">{children}</div>
    </div>
  );
}

/** Labelled form group. The label is PROGRAMMATICALLY associated with
 *  the control (htmlFor/id via useId), and the hint via
 *  aria-describedby — screen readers get the pairing, and the journey
 *  suite can locate fields by their accessible label (v0.5.0). */
function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  const id = React.useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const control = React.isValidElement(children)
    ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
        id, ...(hintId ? { 'aria-describedby': hintId } : {}),
      })
    : children;
  return (
    <div className="form__group">
      <label htmlFor={id}>{label}</label>
      {hint && <span className="form__hint" id={hintId}>{hint}</span>}
      {control}
    </div>
  );
}

function ScopingEditor({ a, locked, onSave, onDirty }: EditorProps) {
  const s = a.scoping ?? { aim: '' };
  const [d, setD] = useState<ScopingBlock>(s);
  const dirty = JSON.stringify(d) !== JSON.stringify(s);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  return (
    <EditorShell stage="scoping" subtitle="Early idea — keep it light">
      <div className="form">
        <Field label="Aim"><textarea className="input" value={d.aim} disabled={locked} onChange={e => setD({ ...d, aim: e.target.value })} /></Field>
        <div className="form__row">
          <Field label="Linked funding / bid" hint="If this is tied to a grant"><input className="input" value={d.fundingLink ?? ''} disabled={locked} onChange={e => setD({ ...d, fundingLink: e.target.value })} /></Field>
          <Field label="Provisional date"><input type="date" className="input" value={(d.provisionalDate ?? '').slice(0,10)} disabled={locked} onChange={e => setD({ ...d, provisionalDate: e.target.value })} /></Field>
        </div>
        <Field label="Partners"><input className="input" value={d.partners ?? ''} disabled={locked} onChange={e => setD({ ...d, partners: e.target.value })} /></Field>
        <Field label="Expected audience"><input className="input" value={d.expectedAudience ?? ''} disabled={locked} onChange={e => setD({ ...d, expectedAudience: e.target.value })} /></Field>
        {!locked && <div><button className="btn btn--ghost" disabled={!dirty} onClick={() => onSave({ scoping: d })}>{dirty ? 'Save scoping' : 'Saved'}</button></div>}
      </div>
    </EditorShell>
  );
}

function PlanEditor({ a, locked, onSave, onDirty, coreSets }: EditorProps & { coreSets: EvaluationCoreSet[] }) {
  const base: PlanBlock = a.plan ?? { healthSafetyConfirmed: false, riskAssessmentConfirmed: false, accessibilityConfirmed: false };
  const [d, setD] = useState<PlanBlock>(base);
  // Top-level fields that belong to Plan in the workflow: when the event
  // will happen, and whether it's free or chargeable (HE-BCI).
  const [pd, setPd] = useState((a.plannedDate ?? '').slice(0, 16));
  const [charge, setCharge] = useState<'' | 'free' | 'chargeable'>(
    a.chargeable === undefined ? '' : a.chargeable ? 'chargeable' : 'free');
  const dirty = JSON.stringify(d) !== JSON.stringify(base)
    || pd !== (a.plannedDate ?? '').slice(0, 16)
    || charge !== (a.chargeable === undefined ? '' : a.chargeable ? 'chargeable' : 'free');
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  const compliance = d.healthSafetyConfirmed && d.riskAssessmentConfirmed && d.accessibilityConfirmed;
  function save() {
    void onSave({
      plan: d,
      plannedDate: pd ? new Date(pd).toISOString() : undefined,
      chargeable: charge === '' ? undefined : charge === 'chargeable',
    });
  }
  return (
    <EditorShell stage="plan" subtitle="The confirmed activity">
      <div className="form">
        {a.supportRequested && (
          <div className="notice notice--info">Support requested. When you continue from Plan, this goes to the FSE team for a quick review, and you’ll get the policy &amp; costing guidance pack.</div>
        )}
        <Field label="Objectives"><textarea className="input" value={d.objectives ?? ''} disabled={locked} onChange={e => setD({ ...d, objectives: e.target.value })} /></Field>
        <Field label="Intended outcomes"><textarea className="input" value={d.intendedOutcomes ?? ''} disabled={locked} onChange={e => setD({ ...d, intendedOutcomes: e.target.value })} /></Field>
        <Field label="Delivery format" hint="In person / online / hybrid, and format"><input className="input" value={d.deliveryFormat ?? ''} disabled={locked} onChange={e => setD({ ...d, deliveryFormat: e.target.value })} /></Field>

        <EvaluationPlanEditor
          plan={d}
          locked={locked}
          coreSets={coreSets}
          onChange={ep => setD({ ...d, evaluationPlan: ep, evaluationApproach: undefined })}
        />
        <div className="form__row">
          <Field label="Planning & prep time (days)" hint={`Whole team, incl. partner liaison — pairs with delivery time at Deliver. ${hoursHint(d.planningTimeDays)}`}>
            <input type="number" className="input" min={0} step={0.5} value={d.planningTimeDays ?? ''} disabled={locked}
              onChange={e => setD({ ...d, planningTimeDays: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </Field>
          <div />
        </div>

        {/* HEAT (Higher Education Access Tracker) eligibility — an
            activity property, set at Plan. Drives the Deliver process
            checklist, the returns-readiness count and the table filter.
            No learner PII is held here (v4). */}
        <label className="checkline">
          <input type="checkbox" checked={!!a.heatEligible} disabled={locked}
            onChange={e => void onSave({ heatEligible: e.target.checked })} />
          <span><strong>In scope for the HEAT return.</strong><br /><span className="form__hint">Widening-participation activity tracked in the Higher Education Access Tracker. Shows a consent/upload checklist at Deliver. Participant data goes to HEAT, never here.</span></span>
        </label>
        <div className="form__row">
          <Field label="Planned date" hint="When it's due to happen — drives reminders and the upcoming view"><input type="datetime-local" className="input" value={pd} disabled={locked} onChange={e => setPd(e.target.value)} /></Field>
          <Field label="Free or chargeable?" hint="Free vs paid-entry — needed for the HE-BCI return">
            <select className="input" value={charge} disabled={locked} onChange={e => setCharge(e.target.value as typeof charge)}>
              <option value="">Not set yet</option>
              <option value="free">Free to attend</option>
              <option value="chargeable">Chargeable (paid entry)</option>
            </select>
          </Field>
        </div>
        {a.supportRequested && <Field label="What support do you need?"><textarea className="input" value={d.resourceRequest ?? ''} disabled={locked} onChange={e => setD({ ...d, resourceRequest: e.target.value })} /></Field>}

        <div className="stack">
          <span className="flabel">Compliance confirmations {compliance ? <span className="badge badge--muted">All confirmed</span> : <span className="badge badge--attention">Incomplete</span>}</span>
          <label className="checkline"><input type="checkbox" checked={d.healthSafetyConfirmed} disabled={locked} onChange={e => setD({ ...d, healthSafetyConfirmed: e.target.checked })} /><span>Health &amp; safety considered</span></label>
          <label className="checkline"><input type="checkbox" checked={d.riskAssessmentConfirmed} disabled={locked} onChange={e => setD({ ...d, riskAssessmentConfirmed: e.target.checked })} /><span>Risk assessment in place (or not required)</span></label>
          <label className="checkline"><input type="checkbox" checked={d.accessibilityConfirmed} disabled={locked} onChange={e => setD({ ...d, accessibilityConfirmed: e.target.checked })} /><span>Accessibility considered</span></label>
          <p className="form__hint">These are expected before delivery, but won’t block you from progressing — the FSE team can follow up.</p>
        </div>

        {!locked && <div><button className="btn btn--ghost" disabled={!dirty} onClick={save}>{dirty ? 'Save plan' : 'Saved'}</button></div>}
      </div>
    </EditorShell>
  );
}

function DeliverEditor({ a, locked, onSave, onDirty }: EditorProps) {
  const base: DeliverBlock = a.deliver ?? {};
  const [d, setD] = useState<DeliverBlock>(base);
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  // Confirming reach saves outside this form, so report again after any
  // write to the record: other edits here may still be unsaved.
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty, a.updatedAt]);
  // ...and take on the confirmed figures, or saving this form later
  // would put the old one back.
  const held = base.legacyReach;
  const lastHeld = React.useRef(held);
  useEffect(() => {
    if (lastHeld.current === held) return;
    lastHeld.current = held;
    setD(prev => {
      const { legacyReach: _settled, ...rest } = prev;
      return { ...a.deliver, ...rest, attendance: rest.attendance ?? a.deliver?.attendance, onlineReach: a.deliver?.onlineReach };
    });
  }, [held, a.deliver]);
  // v3 (touchstone §2): the Deliver form adapts to the activity type —
  // an attended event asks for a venue; a produced output asks when it
  // was completed and where it lives; audience figures follow the type. Same data
  // shape underneath; the profile is data on the type vocabulary.
  const prof = deliverProfile(a.activityType);
  return (
    <EditorShell stage="deliver" subtitle={prof.stageBlurb}>
      <div className="form">
        <div className="form__row">
          <Field label={prof.dateLabel} hint={prof.dateHint}><input type="datetime-local" className="input" value={(d.eventDate ?? '').slice(0,16)} disabled={locked} onChange={e => setD({ ...d, eventDate: e.target.value })} /></Field>
          <Field label={prof.placeLabel} hint={prof.placeHint}><input className="input" value={d.venue ?? ''} disabled={locked} placeholder={prof.mode === 'event' ? 'e.g. Manchester Museum' : undefined} onChange={e => setD({ ...d, venue: e.target.value })} /></Field>
        </div>
        {prof.showAttendance && (
          <div className="form__row">
            <Field label={prof.attendanceLabel}><input type="number" min="0" className="input" value={d.attendance ?? ''} disabled={locked} onChange={e => setD({ ...d, attendance: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
            <Field label="Attendance basis" hint="HE-BCI: estimates are fine for festivals and exhibitions">
              <select className="input" value={d.attendanceBasis ?? ''} disabled={locked} onChange={e => setD({ ...d, attendanceBasis: e.target.value === '' ? undefined : e.target.value as 'actual' | 'estimated' })}>
                <option value="">Not recorded</option>
                <option value="actual">Counted (actual)</option>
                <option value="estimated">Estimated</option>
              </select>
            </Field>
          </div>
        )}
        <div className="form__row">
          <Field label="Staff time (days)" hint={`HE-BCI: academic staff time. ${hoursHint(d.staffTimeDays)}`}><input type="number" min="0" step="0.5" className="input" value={d.staffTimeDays ?? ''} disabled={locked} onChange={e => setD({ ...d, staffTimeDays: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
          {prof.showOnline && (
            <Field label={prof.onlineLabel} hint={held !== undefined ? 'Confirm the earlier reach figure at the top of this record first' : prof.onlineHint}>
              <input type="number" min="0" className="input" value={d.onlineReach ?? ''} disabled={locked || held !== undefined} onChange={e => setD({ ...d, onlineReach: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </Field>
          )}
          {prof.showAmount && (
            <Field label="Amount requested (£)" hint="Kept apart from audience figures">
              <input type="number" min="0" className="input" value={d.amountRequested ?? ''} disabled={locked} onChange={e => setD({ ...d, amountRequested: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </Field>
          )}
        </div>
        <Field label="Adjustments from plan"><textarea className="input" value={d.adjustments ?? ''} disabled={locked} onChange={e => setD({ ...d, adjustments: e.target.value })} /></Field>
        <Field label="Observations"><textarea className="input" value={d.observations ?? ''} disabled={locked} onChange={e => setD({ ...d, observations: e.target.value })} /></Field>
        <Field label="Media / coverage links"><input className="input" value={d.mediaLinks ?? ''} disabled={locked} onChange={e => setD({ ...d, mediaLinks: e.target.value })} /></Field>

        {a.heatEligible && (
          <div className="stack">
            <span className="flabel">HEAT process checklist {heatComplete(d.heat) ? <span className="badge badge--muted">Complete</span> : <span className="badge badge--attention">Outstanding</span>}</span>
            <p className="form__hint">The admin steps for the Higher Education Access Tracker. This tracks paperwork only — participant data is collected on consent forms and goes to HEAT, never into this system.</p>
            <label className="checkline"><input type="checkbox" checked={!!d.heat?.consentFormsCollected} disabled={locked} onChange={e => setD({ ...d, heat: { ...heatOf(d), consentFormsCollected: e.target.checked } })} /><span>Consent forms collected from participants</span></label>
            <label className="checkline"><input type="checkbox" checked={!!d.heat?.uploadedToHeat} disabled={locked} onChange={e => setD({ ...d, heat: { ...heatOf(d), uploadedToHeat: e.target.checked } })} /><span>Participant data uploaded to HEAT</span></label>
            {d.heat?.uploadedToHeat && (
              <Field label="Upload date" hint="When the data went to HEAT"><input type="date" className="input" style={{ maxWidth: '220px' }} value={(d.heat?.uploadDate ?? '').slice(0, 10)} disabled={locked} onChange={e => setD({ ...d, heat: { ...heatOf(d), uploadDate: e.target.value || undefined } })} /></Field>
            )}
          </div>
        )}

        {!locked && <div><button className="btn btn--ghost" disabled={!dirty} onClick={() => onSave({ deliver: d })}>{dirty ? 'Save delivery' : 'Saved'}</button></div>}
      </div>
    </EditorShell>
  );
}

function ReportEditor({ a, locked, onSave, onDirty }: EditorProps) {
  const base: ReportBlock = a.report ?? {};
  const [d, setD] = useState<ReportBlock>(base);
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  const ep = a.plan?.evaluationPlan;
  const questions: EvaluationQuestion[] = ep ? [...ep.coreQuestions, ...ep.customQuestions] : [];
  const answerOf = (qid: string) => d.evaluationResponses?.find(r => r.questionId === qid)?.answer ?? '';
  function setAnswer(qid: string, answer: string) {
    const rest = (d.evaluationResponses ?? []).filter(r => r.questionId !== qid);
    const responses: EvaluationResponse[] = answer === '' ? rest : [...rest, { questionId: qid, answer }];
    setD({ ...d, evaluationResponses: responses });
  }
  return (
    <EditorShell stage="report" subtitle="Outcomes and reflection">
      <div className="form">
        {ep ? (
          <div className="form__group">
            <span className="flabel">Your evaluation <span className="muted">— the questions you planned{ep.coreSetVersion.includes('draft') ? ' (core set is a draft pending Faculty sign-off)' : ''}</span></span>
            <div className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.35rem' }}>
              {questions.map(q => (
                <div className="form__group" key={q.id} style={{ marginBottom: '0.6rem' }}>
                  <label>{q.text}{ep.customQuestions.some(c => c.id === q.id) && <span className="muted small"> (yours)</span>}</label>
                  {q.hint && <span className="form__hint">{q.hint}</span>}
                  {q.kind === 'scale' && (
                    <select className="input" style={{ maxWidth: '220px' }} aria-label={q.text} value={answerOf(q.id)} disabled={locked} onChange={e => setAnswer(q.id, e.target.value)}>
                      <option value="">Not answered</option>
                      {[1, 2, 3, 4, 5].map(n => <option key={n} value={String(n)}>{n}{n === 1 ? ' — strongly disagree' : n === 5 ? ' — strongly agree' : ''}</option>)}
                    </select>
                  )}
                  {q.kind === 'yes_no' && (
                    <select className="input" style={{ maxWidth: '220px' }} aria-label={q.text} value={answerOf(q.id)} disabled={locked} onChange={e => setAnswer(q.id, e.target.value)}>
                      <option value="">Not answered</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  )}
                  {q.kind === 'number' && (
                    <input type="number" className="input" style={{ maxWidth: '220px' }} aria-label={q.text} value={answerOf(q.id)} disabled={locked} onChange={e => setAnswer(q.id, e.target.value)} />
                  )}
                  {q.kind === 'text' && (
                    <textarea className="input" aria-label={q.text} value={answerOf(q.id)} disabled={locked} onChange={e => setAnswer(q.id, e.target.value)} />
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="notice notice--info">No structured evaluation plan was made at Plan{a.plan?.evaluationApproach ? ` (approach noted: “${a.plan.evaluationApproach}”)` : ''} — you can still go back to the Plan tab and build one, or evaluate in the fields below.</div>
        )}
        <Field label="Headline metrics" hint="The numbers that matter"><textarea className="input" value={d.quantMetrics ?? ''} disabled={locked} onChange={e => setD({ ...d, quantMetrics: e.target.value })} /></Field>
        <Field label="Qualitative feedback" hint="Quotes, themes"><textarea className="input" value={d.qualFeedback ?? ''} disabled={locked} onChange={e => setD({ ...d, qualFeedback: e.target.value })} /></Field>
        <Field label="Learning points"><textarea className="input" value={d.learningPoints ?? ''} disabled={locked} onChange={e => setD({ ...d, learningPoints: e.target.value })} /></Field>
        <Field label="Follow-ups"><textarea className="input" value={d.followUps ?? ''} disabled={locked} onChange={e => setD({ ...d, followUps: e.target.value })} /></Field>
        <Field label="Evidence for impact" hint="Case-study material, evidence links"><textarea className="input" value={d.impactEvidence ?? ''} disabled={locked} onChange={e => setD({ ...d, impactEvidence: e.target.value })} /></Field>
        {!locked && <div><button className="btn btn--ghost" disabled={!dirty} onClick={() => onSave({ report: d })}>{dirty ? 'Save evaluation' : 'Saved'}</button></div>}
      </div>
    </EditorShell>
  );
}

interface EditorProps { a: Activity; locked: boolean; onSave: (patch: Partial<Activity>) => Promise<void>; onDirty?: (dirty: boolean) => void; }

/* ---- HEAT checklist helpers (v4) ---- */
const heatOf = (d: DeliverBlock): HeatChecklist =>
  d.heat ?? { consentFormsCollected: false, uploadedToHeat: false };
const heatComplete = (h?: HeatChecklist): boolean =>
  !!h && h.consentFormsCollected && h.uploadedToHeat;

/* ---------------- helpers ---------------- */
function stageReached(a: Activity, s: Stage): boolean {
  if (s === 'scoping') return true;
  const order = STAGE_ORDER.indexOf(a.stage === 'cancelled' ? 'report' : a.stage);
  return STAGE_ORDER.indexOf(s) <= Math.max(order, currentReachedIndex(a));
}
function currentReachedIndex(a: Activity): number {
  let idx = 0;
  if (a.plan) idx = Math.max(idx, 1);
  if (a.deliver) idx = Math.max(idx, 2);
  if (a.report) idx = Math.max(idx, 3);
  const cur = a.stage === 'cancelled' || a.stage === 'closed' ? 3 : STAGE_ORDER.indexOf(a.stage);
  return Math.max(idx, cur);
}
function canEditStage(a: Activity, s: Stage): boolean {
  return STAGE_ORDER.indexOf(s) <= currentReachedIndex(a) + 1;
}
function currentEditableStage(a: Activity): Stage {
  if (a.stage === 'closed' || a.stage === 'cancelled') return 'scoping';
  return a.stage === 'report' ? 'report' : a.stage;
}

export { formatDate };

/* ---------------- Structured evaluation (v3, touchstone §6) ---------------- */

const QUESTION_KINDS: { id: EvaluationQuestionKind; label: string }[] = [
  { id: 'scale', label: 'Scale (1–5)' },
  { id: 'yes_no', label: 'Yes / no' },
  { id: 'number', label: 'A number' },
  { id: 'text', label: 'Free text' },
];

/** Authored at Plan: the Faculty core questions (snapshotted into the
 *  plan, so later edits to the core set never change an instrument
 *  someone already planned against) plus the submitter's own custom
 *  questions. Answered at Report & Evaluate. */
function EvaluationPlanEditor({ plan, locked, coreSets, onChange }: {
  plan: PlanBlock; locked: boolean; coreSets: EvaluationCoreSet[];
  onChange: (ep: EvaluationPlan) => void;
}) {
  const [qText, setQText] = useState('');
  const [qKind, setQKind] = useState<EvaluationQuestionKind>('text');
  const ep = plan.evaluationPlan;
  const core = coreSets[0]; // one Faculty set for now; versioned data

  function start() {
    if (!core) return;
    onChange({
      coreSetId: core.id, coreSetVersion: core.version,
      coreQuestions: core.questions,
      customQuestions: [],
      // The old free-text approach is absorbed, not lost.
      notes: plan.evaluationApproach || undefined,
    });
  }
  function addCustom() {
    if (!ep || qText.trim().length < 3) return;
    const q: EvaluationQuestion = { id: `q-${Math.random().toString(36).slice(2, 8)}`, text: qText.trim(), kind: qKind };
    onChange({ ...ep, customQuestions: [...ep.customQuestions, q] });
    setQText('');
  }
  function removeCustom(id: string) {
    if (!ep) return;
    onChange({ ...ep, customQuestions: ep.customQuestions.filter(q => q.id !== id) });
  }

  if (!ep) {
    return (
      <div className="form__group">
        <span className="flabel">Evaluation plan</span>
        <p className="form__hint">
          Decide now how you'll know it worked — the same questions come back to be answered at Report &amp; Evaluate.
          The Faculty's core questions are included automatically{core?.status === 'draft' ? ' (draft set, pending Faculty sign-off)' : ''}; add your own alongside.
          {plan.evaluationApproach ? ' Your existing approach notes will be kept.' : ''}
        </p>
        {!locked && <div><button type="button" className="btn btn--ghost btn--sm" onClick={start} disabled={!core}>Build the evaluation plan</button></div>}
      </div>
    );
  }

  return (
    <div className="form__group">
      <span className="flabel">Evaluation plan <span className="muted">— answered at Report &amp; Evaluate</span></span>
      <div className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.35rem' }}>
        <p className="small muted" style={{ marginBottom: '0.5rem' }}>
          Faculty core questions ({ep.coreSetVersion}{ep.coreSetVersion.includes('draft') ? ' — draft pending sign-off' : ''}) — asked of every activity so results add up Faculty-wide:
        </p>
        <ol className="small" style={{ margin: '0 0 0.75rem 1.1rem', padding: 0 }}>
          {ep.coreQuestions.map(q => (
            <li key={q.id} style={{ marginBottom: '0.2rem' }}>{q.text} <span className="muted">({QUESTION_KINDS.find(k => k.id === q.kind)?.label})</span></li>
          ))}
        </ol>
        <p className="small muted" style={{ marginBottom: '0.35rem' }}>Your own questions for this activity:</p>
        {ep.customQuestions.length === 0 && <p className="small muted" style={{ fontStyle: 'italic' }}>None yet.</p>}
        <ol className="small" style={{ margin: '0 0 0.5rem 1.1rem', padding: 0 }}>
          {ep.customQuestions.map(q => (
            <li key={q.id} style={{ marginBottom: '0.2rem' }}>
              {q.text} <span className="muted">({QUESTION_KINDS.find(k => k.id === q.kind)?.label})</span>
              {!locked && <button type="button" className="btn btn--ghost btn--sm" style={{ marginLeft: '0.4rem', padding: '0 0.35rem' }} onClick={() => removeCustom(q.id)} aria-label={`Remove question: ${q.text}`}>✕</button>}
            </li>
          ))}
        </ol>
        {!locked && (
          <div className="cluster">
            <input className="input" style={{ maxWidth: '340px' }} placeholder="Add a question of your own…" value={qText} onChange={e => setQText(e.target.value)} aria-label="Custom question text" />
            <select className="input" style={{ maxWidth: '150px' }} value={qKind} onChange={e => setQKind(e.target.value as EvaluationQuestionKind)} aria-label="Answer type">
              {QUESTION_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
            <button type="button" className="btn btn--ghost btn--sm" aria-label="Add question" disabled={qText.trim().length < 3} onClick={addCustom}>Add</button>
          </div>
        )}
        <div className="form__group" style={{ marginTop: '0.75rem' }}>
          <label>Approach notes <span className="muted">(how you'll collect it)</span></label>
          <input className="input" value={ep.notes ?? ''} disabled={locked} onChange={e => onChange({ ...ep, notes: e.target.value })} />
        </div>
      </div>
    </div>
  );
}

/* ---------------- Guidance panel (v0.4.0) ---------------- */

const RESOURCE_KIND_LABELS: Record<Resource['kind'], string> = {
  guide: 'Guide', template: 'Template', policy: 'Policy', tool: 'Tool',
  case_study: 'Case study', link: 'Link',
};

/** Tools, documents and links matched to this activity at this stage —
 *  the reason engaging early pays (touchstone §4a). Read-only here;
 *  the catalogue is data (db.resources) and FSE CRUD is backlogged. */
function GuidancePanel({ a, stage, resources }: { a: Activity; stage: Stage; resources: Resource[] }) {
  const matched = resourcesFor(resources, a, stage);
  // Expanded by default: the first item with real content starts open,
  // so the offer is visible without a click (prominence rework).
  const [open, setOpen] = useState<string | null>(
    () => matched.find(r => r.status === 'live' && r.body)?.id ?? null);
  const [showAll, setShowAll] = useState(false);
  if (matched.length === 0) return null;
  const visible = showAll ? matched : matched.slice(0, 6);
  return (
    <aside className="guidance" data-stage={stage} aria-label="Guidance for this stage">
      <div className="guidance__head">
        <h3>Help for this step</h3>
        <span className="muted small">Matched to this activity · {matched.length}</span>
      </div>
      <ul className="guidance__list">
        {visible.map(r => (
          <li key={r.id} className="guidance__item">
            <div className="guidance__row">
              <span className={`gkind gkind--${r.kind}`}>{RESOURCE_KIND_LABELS[r.kind]}</span>
              <div className="guidance__text">
                <strong>{r.title}</strong>{r.status === 'placeholder' && <span className="tag" title="Content being prepared — see docs/RESOURCE_PLAN.md"> coming</span>}
                <span className="row-sub">{r.summary}</span>
              </div>
              <span className="cluster" style={{ gap: '0.4rem' }}>
                {r.body && (
                  <button className="btn btn--ghost btn--sm" aria-label={`${open === r.id ? 'Hide' : 'Read'}: ${r.title}`} onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {open === r.id ? 'Hide' : 'Read'}
                  </button>
                )}
                {r.url && <a className="btn btn--ghost btn--sm" href={r.url} target="_blank" rel="noreferrer">Open ↗</a>}
              </span>
            </div>
            {open === r.id && r.body && <p className="guidance__body">{r.body}</p>}
          </li>
        ))}
      </ul>
      {matched.length > 6 && (
        <button className="btn btn--ghost btn--sm" style={{ marginTop: '0.5rem' }} onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${matched.length}`}
        </button>
      )}
    </aside>
  );
}
