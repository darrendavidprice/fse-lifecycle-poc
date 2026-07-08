import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import type { Store } from '../store';
import type {
  Activity, Stage, DepartmentId, ActivityTypeId, AudienceTypeId,
  StrategicPriorityId, Contributor, PartnerOrganisation, Resource, CollaborationRequest,
} from '../data/types';
import { CURRENT_SUBMITTER } from '../context/RoleContext';
import { DEPARTMENTS, ACTIVITY_TYPES, AUDIENCE_TYPES, STAGE_META, contributorRoleLabel } from '../data/vocabularies';
import { api, db } from '../data/api';
import { uid } from '../lib/format';
import { PersonPicker } from '../components/PersonPicker';
import { resourcesFor, type GuidanceContext } from '../lifecycle/guidance';
import { isLive } from './Collaborate';

/* Create flow. A submitter can start at Scoping (just an idea) or jump
   straight to Plan. Retrospective entry (log something already done) is
   supported by picking a later start stage — the record is created at
   that stage and the earlier blocks can be filled on the detail page.
   Kept intentionally light: the detail page is where stage data is
   completed and iterated. */

const START_CHOICES: { stage: Stage; label: string; blurb: string }[] = [
  { stage: 'scoping', label: 'An early idea', blurb: STAGE_META.scoping.blurb },
  { stage: 'plan', label: 'A planned activity', blurb: STAGE_META.plan.blurb },
  { stage: 'deliver', label: 'Something already run', blurb: 'Log retrospectively — you’ll add delivery and evaluation next.' },
];

export function NewActivity({ store }: { store: Store }) {
  const nav = useNavigate();
  const [startStage, setStartStage] = useState<Stage>('scoping');
  const [title, setTitle] = useState('');
  const [aim, setAim] = useState('');
  const [department, setDepartment] = useState<DepartmentId>(CURRENT_SUBMITTER.department ?? 'physics_astronomy');
  const [activityType, setActivityType] = useState<ActivityTypeId>('public_event');
  const [audiences, setAudiences] = useState<AudienceTypeId[]>([]);
  const [themes, setThemes] = useState<StrategicPriorityId[]>([]);
  const [priorityAudience, setPriority] = useState(false);
  const [supportRequested, setSupport] = useState(false);
  const [plannedDate, setPlannedDate] = useState('');
  // Contributors: the creator leads; anyone else is added with a role
  // by @manchester.ac.uk email (the future SSO identity key).
  const [also, setAlso] = useState<Contributor[]>([]);
  // Partner organisations: pick existing or quick-add by name.
  const [partnerIds, setPartnerIds] = useState<string[]>([]);
  const [newPartner, setNewPartner] = useState('');
  const [busy, setBusy] = useState(false);

  async function quickAddPartner() {
    const name = newPartner.trim();
    if (name.length < 2) return;
    const now = new Date().toISOString();
    const partner: PartnerOrganisation = { id: uid('prt'), name, createdAt: now, updatedAt: now };
    await db.partners.create(partner);
    await store.refresh();
    setPartnerIds(ids => [...ids, partner.id]);
    setNewPartner('');
  }

  const toggle = <T,>(list: T[], v: T, set: (x: T[]) => void) =>
    set(list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const canSave = title.trim().length > 2 && aim.trim().length > 2 && audiences.length > 0;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    const now = new Date().toISOString();
    const a: Activity = {
      id: uid(), title: title.trim(), stage: startStage, approval: 'not_required',
      supportRequested, department, activityType, audiences, themes, priorityAudience,
      contributors: [{ person: CURRENT_SUBMITTER, role: 'led' }, ...also],
      partnerIds,
      plannedDate: plannedDate ? new Date(plannedDate).toISOString() : undefined,
      scoping: { aim: aim.trim() },
      ...(startStage !== 'scoping' ? { plan: { healthSafetyConfirmed: false, riskAssessmentConfirmed: false, accessibilityConfirmed: false } } : {}),
      createdAt: now, updatedAt: now,
      audit: [], // the data layer writes the creation entry
      emails: [],
    };
    await api.create(a);
    await store.refresh();
    nav(`/activity/${a.id}`);
  }

  return (
    <div className="container page">
      <div className="page__head">
        <span className="eyebrow">New</span>
        <h1 className="page__title">Log an activity</h1>
        <p className="page__lead">Capture the essentials now. You’ll flesh out each stage — plan, delivery, evaluation — on the next screen, whenever you’re ready.</p>
      </div>

      <div className="card" style={{ maxWidth: '820px' }}>
        <div className="form">
          <div className="form__group">
            <span className="flabel">Where are you starting?</span>
            <div className="chips" role="group" aria-label="Starting stage">
              {START_CHOICES.map(c => (
                <button
                  key={c.stage}
                  type="button"
                  className="chip-toggle"
                  aria-pressed={startStage === c.stage}
                  onClick={() => setStartStage(c.stage)}
                  title={c.blurb}
                >{c.label}</button>
              ))}
            </div>
            <p className="form__hint">{START_CHOICES.find(c => c.stage === startStage)?.blurb}</p>
          </div>

          <div className="form__group">
            <label htmlFor="title">Title</label>
            <input id="title" className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Dark matter roadshow for sixth forms" />
          </div>

          <div className="form__group">
            <label htmlFor="aim">Aim</label>
            <textarea id="aim" className="input" value={aim} onChange={e => setAim(e.target.value)} placeholder="In a sentence or two — what is this, and what do you hope it achieves?" />
          </div>

          <div className="form__row">
            <div className="form__group">
              <label htmlFor="dept">Department</label>
              <select id="dept" className="input" value={department} onChange={e => setDepartment(e.target.value as DepartmentId)}>
                {DEPARTMENTS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </div>
            <div className="form__group">
              <label htmlFor="type">Activity type</label>
              <select id="type" className="input" value={activityType} onChange={e => setActivityType(e.target.value as ActivityTypeId)}>
                {ACTIVITY_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
          </div>

          <div className="form__group">
            <span className="flabel">Audience <span className="muted">(choose at least one)</span></span>
            <div className="chips">
              {AUDIENCE_TYPES.map(x => (
                <button key={x.id} type="button" className="chip-toggle" aria-pressed={audiences.includes(x.id)} onClick={() => toggle(audiences, x.id, setAudiences)}>{x.label}</button>
              ))}
            </div>
          </div>

          <div className="form__group">
            <span className="flabel">Strategic priorities <span className="muted">(optional)</span></span>
            <div className="chips">
              {(store.priorities ?? []).map(x => (
                <button key={x.id} type="button" className="chip-toggle" aria-pressed={themes.includes(x.id)} onClick={() => toggle(themes, x.id, setThemes)}>{x.label}</button>
              ))}
            </div>
          </div>

          <div className="form__group">
            <label htmlFor="planned">Planned date <span className="muted">(optional — firm it up later)</span></label>
            <input id="planned" type="date" className="input" style={{ maxWidth: '220px' }} value={plannedDate} onChange={e => setPlannedDate(e.target.value)} />
          </div>

          {/* Creation-time guidance preview (v0.5.0 prominence rework):
              the same matcher that drives the record sidebar runs
              against the DRAFT, so the offer is visible before anything
              is saved — and visibly changes with type and audience. */}
          <GuidancePreview
            resources={store.resources ?? []}
            draft={{ activityType, audiences, themes, supportRequested, priorityAudience }}
            stage={startStage}
          />

          <RelatedCollabPosts
            posts={store.collabRequests ?? []}
            activityType={activityType}
            audiences={audiences}
          />

          <div className="form__group">
            <span className="flabel">Who else is involved? <span className="muted">(optional)</span></span>
            <p className="form__hint">You're recorded as the lead. Add colleagues by their University email with how they're contributing — this feeds their engagement record too. Names prefill where we know them, and stay editable.</p>
            {also.length > 0 && (
              <div className="chips" style={{ marginBottom: '0.5rem' }}>
                {also.map(c => (
                  <button key={c.person.email} type="button" className="chip-toggle" aria-pressed onClick={() => setAlso(also.filter(x => x.person.email !== c.person.email))} title={`${c.person.email} — remove`}>
                    {c.person.name} · {contributorRoleLabel(c.role)} ✕
                  </button>
                ))}
              </div>
            )}
            <PersonPicker
              items={store.items ?? []}
              myEmail={CURRENT_SUBMITTER.email}
              exclude={[CURRENT_SUBMITTER.email, ...also.map(c => c.person.email)]}
              onAdd={(person, role) => setAlso(list => [...list, { person, role }])}
            />
          </div>

          <div className="form__group">
            <span className="flabel">Partner organisations <span className="muted">(optional)</span></span>
            <div className="chips">
              {(store.partners ?? []).map(px => (
                <button key={px.id} type="button" className="chip-toggle" aria-pressed={partnerIds.includes(px.id)} onClick={() => toggle(partnerIds, px.id, setPartnerIds)}>{px.name}</button>
              ))}
            </div>
            <div className="cluster" style={{ marginTop: '0.5rem' }}>
              <input className="input" style={{ maxWidth: '300px' }} placeholder="Not listed? Add by name…" value={newPartner} onChange={e => setNewPartner(e.target.value)} aria-label="New partner name" />
              <button type="button" className="btn btn--ghost btn--sm" disabled={newPartner.trim().length < 2} onClick={quickAddPartner}>Add partner</button>
            </div>
          </div>

          <label className="checkline">
            <input type="checkbox" checked={priorityAudience} onChange={e => setPriority(e.target.checked)} />
            <span><strong>Reaches a priority or under-served audience.</strong><br /><span className="form__hint">Flags this for widening-participation reporting.</span></span>
          </label>

          <label className="checkline">
            <input type="checkbox" checked={supportRequested} onChange={e => setSupport(e.target.checked)} />
            <span><strong>I’ll need support from the FSE Engagement team.</strong><br /><span className="form__hint">Funding, staff time, venue links, risk-assessment review, and so on. This routes the activity for a quick review at the right point — you can change it later.</span></span>
          </label>

          <div className="cluster">
            <button className="btn btn--primary" disabled={!canSave || busy} onClick={save}>{busy ? 'Saving…' : 'Create activity'}</button>
            <button className="btn btn--ghost" onClick={() => nav(-1)} type="button">Cancel</button>
            {!canSave && <span className="form__hint">Add a title, an aim, and at least one audience to continue.</span>}
          </div>
          <p className="form__hint" style={{ marginTop: '-0.5rem' }}>
            This record is kept as part of your engagement history and Faculty reporting — see <Link to="/about-your-data">about your data</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Creation-time guidance preview (v0.5.0) ---------------- */

function GuidancePreview({ resources, draft, stage }: {
  resources: Resource[]; draft: GuidanceContext; stage: Stage;
}) {
  const matched = resourcesFor(resources, draft, stage).slice(0, 4);
  if (matched.length === 0) return null;
  return (
    <aside className="guidance" style={{ marginTop: 0 }} data-stage={stage} aria-label="Guidance that will be available">
      <div className="guidance__head">
        <h3>Help you'll get with this</h3>
        <span className="muted small">Matched as you type</span>
      </div>
      <ul className="guidance__list">
        {matched.map(r => (
          <li key={r.id} className="guidance__item">
            <div className="guidance__text">
              <strong>{r.title}</strong>{r.status === 'placeholder' && <span className="tag"> coming</span>}
              <span className="row-sub">{r.summary}</span>
            </div>
          </li>
        ))}
      </ul>
      <p className="form__hint" style={{ marginTop: '0.5rem' }}>
        Guidance like this sits beside every step of your record, matched to the stage, activity type and audience.
      </p>
    </aside>
  );
}

/** Open pinboard posts that look like this draft — people to team up
 *  with, surfaced at the moment of creation. Records stay private; the
 *  BOARD is the discovery surface, so this suggests posts, not other
 *  people's activities. */
function RelatedCollabPosts({ posts, activityType, audiences }: {
  posts: CollaborationRequest[]; activityType: ActivityTypeId; audiences: AudienceTypeId[];
}) {
  const related = posts
    .filter(c => isLive(c))
    .filter(c =>
      (c.activityTypes ?? []).includes(activityType)
      || (c.audiences ?? []).some(x => audiences.includes(x)))
    .slice(0, 3);
  if (related.length === 0) return null;
  return (
    <div className="notice notice--info" role="note">
      <strong>Colleagues are looking for collaborators on similar work:</strong>
      <ul style={{ margin: '0.4rem 0 0 1.1rem', padding: 0 }}>
        {related.map(c => (
          <li key={c.id} className="small" style={{ marginBottom: '0.2rem' }}>
            {c.title} <span className="muted">— {c.postedBy.name}</span>
          </li>
        ))}
      </ul>
      <p className="small" style={{ marginTop: '0.4rem' }}>See the <Link to="/collaborate">collaboration board</Link>.</p>
    </div>
  );
}
