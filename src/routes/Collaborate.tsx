import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Store } from '../store';
import type {
  CollaborationRequest, ActivityTypeId, AudienceTypeId, DepartmentId,
} from '../data/types';
import { ACTIVITY_TYPES, AUDIENCE_TYPES, DEPARTMENTS, activityTypeLabel, audienceLabel, departmentLabel } from '../data/vocabularies';
import { db } from '../data/api';
import { useRole } from '../context/RoleContext';
import { uid, formatDate, relative } from '../lib/format';

/* ============================================================
   Collaboration board — the discovery surface (touchstone §5,
   redesigned 2026-07-05).

   Activity RECORDS are visible only to their contributors and the
   FSE team. The board is the ONLY cross-staff surface: self-authored
   "requests for collaboration" that a member of staff chooses to
   post — opt-in by construction, expiring, and admin-editable. The
   privacy-notice ask is therefore small and precise: "posts you
   choose to publish to the board are visible to authenticated FSE
   staff until they expire".

   Everything here goes through db.collabRequests (the seam); posts
   are plain CRUD, not lifecycle records — no transition() needed.
   ============================================================ */

const DEFAULT_EXPIRY_DAYS = 60;

export function isLive(c: CollaborationRequest, at: Date = new Date()): boolean {
  return c.status === 'open' && new Date(c.expiresAt).getTime() > at.getTime();
}

export function Collaborate({ store }: { store: Store }) {
  const { actor, isFSE } = useRole();
  const posts = store.collabRequests;
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<ActivityTypeId | ''>('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<CollaborationRequest | null>(null);

  const mine = useMemo(
    () => (posts ?? []).filter(c => c.postedBy.email === actor.email),
    [posts, actor.email],
  );
  const board = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (posts ?? [])
      .filter(c => isLive(c))
      .filter(c => !typeFilter || (c.activityTypes ?? []).includes(typeFilter))
      .filter(c => !t
        || c.title.toLowerCase().includes(t)
        || c.description.toLowerCase().includes(t)
        || (c.lookingFor ?? '').toLowerCase().includes(t)
        || c.postedBy.name.toLowerCase().includes(t))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [posts, q, typeFilter]);

  // Off-board posts the current viewer should still see: their own,
  // and (for FSE) everyone's — expired / filled / withdrawn.
  const offBoard = useMemo(
    () => (posts ?? [])
      .filter(c => !isLive(c))
      .filter(c => isFSE || c.postedBy.email === actor.email)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [posts, isFSE, actor.email],
  );

  if (!posts) return <div className="container page"><p className="muted">Loading…</p></div>;

  async function save(draft: CollaborationRequest) {
    if (posts!.some(c => c.id === draft.id)) await db.collabRequests.update(draft.id, draft);
    else await db.collabRequests.create(draft);
    await store.refresh();
    setShowForm(false); setEditing(null);
  }
  async function setStatus(c: CollaborationRequest, status: CollaborationRequest['status']) {
    await db.collabRequests.update(c.id, { status });
    await store.refresh();
  }
  async function extend(c: CollaborationRequest) {
    const expiresAt = new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 86400000).toISOString();
    await db.collabRequests.update(c.id, { expiresAt, status: 'open' });
    await store.refresh();
  }

  const canManage = (c: CollaborationRequest) => isFSE || c.postedBy.email === actor.email;

  return (
    <div className="container page">
      <div className="page__head">
        <span className="eyebrow">{isFSE ? 'FSE Engagement · back office' : 'Find collaborators'}</span>
        <h1 className="page__title">Collaboration board</h1>
        <p className="page__lead">
          Requests for collaboration from colleagues across the Faculty — help wanted, skills sought, ideas
          looking for partners. Posts are written by the person asking and expire automatically.
          Your activity records themselves stay private to you, your contributors and the FSE team;
          only what you choose to post here is visible to other staff.
        </p>
      </div>

      <div className="spread" style={{ marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div className="cluster">
          <input className="input" style={{ maxWidth: '280px' }} placeholder="Search the board…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search collaboration requests" />
          <select className="input" style={{ maxWidth: '240px' }} value={typeFilter} onChange={e => setTypeFilter(e.target.value as ActivityTypeId | '')} aria-label="Filter by activity type">
            <option value="">All activity types</option>
            {ACTIVITY_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        <button className="btn btn--primary" onClick={() => { setEditing(null); setShowForm(true); }}>Post a request</button>
      </div>

      {(showForm || editing) && (
        <PostForm
          initial={editing ?? undefined}
          actorIsFSE={isFSE}
          store={store}
          actorEmail={actor.email}
          actorName={actor.name}
          actorDept={actor.department}
          onCancel={() => { setShowForm(false); setEditing(null); }}
          onSave={save}
        />
      )}

      {board.length === 0 && !showForm && (
        <div className="empty"><h3>Nothing on the board right now</h3><p className="muted">Post a request and colleagues across the Faculty will see it here.</p></div>
      )}

      <div className="stack" style={{ gap: '1rem' }}>
        {board.map(c => (
          <PostCard key={c.id} c={c} canManage={canManage(c)} isFSE={isFSE}
            onEdit={() => { setEditing(c); setShowForm(false); }}
            onFilled={() => setStatus(c, 'filled')}
            onWithdraw={() => setStatus(c, 'withdrawn')} />
        ))}
      </div>

      {offBoard.length > 0 && (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">{isFSE ? 'Off the board' : 'Your past posts'}</h2>
            <span className="muted small">Expired, filled or withdrawn — {isFSE ? 'visible to the team and each poster' : 'only you (and the FSE team) see these'}</span>
          </div>
          <div className="stack" style={{ gap: '1rem' }}>
            {offBoard.map(c => (
              <PostCard key={c.id} c={c} canManage={canManage(c)} isFSE={isFSE} muted
                onEdit={() => { setEditing(c); setShowForm(false); }}
                onFilled={() => setStatus(c, 'filled')}
                onWithdraw={() => setStatus(c, 'withdrawn')}
                onExtend={() => extend(c)} />
            ))}
          </div>
        </section>
      )}

      {!isFSE && mine.length === 0 && (
        <p className="muted small" style={{ marginTop: '2rem' }}>
          Posting here is entirely voluntary. What you post (and your name as the poster) is visible to
          Faculty staff until the post expires — see <Link to="/about-your-data">about your data</Link>.
        </p>
      )}
    </div>
  );
}

/* ---------------- Post card ---------------- */

function PostCard({ c, canManage, isFSE, muted, onEdit, onFilled, onWithdraw, onExtend }: {
  c: CollaborationRequest; canManage: boolean; isFSE: boolean; muted?: boolean;
  onEdit: () => void; onFilled: () => void; onWithdraw: () => void; onExtend?: () => void;
}) {
  const live = isLive(c);
  return (
    <article className="card" style={muted ? { opacity: 0.75 } : undefined} aria-label={`Collaboration request: ${c.title}`}>
      <div className="spread" style={{ alignItems: 'flex-start', gap: '1rem' }}>
        <div style={{ flex: '1 1 420px', minWidth: 0 }}>
          <div className="cluster" style={{ gap: '0.4rem', marginBottom: '0.35rem' }}>
            {!live && <span className="badge badge--muted">{c.status === 'open' ? 'Expired' : c.status === 'filled' ? 'Filled' : 'Withdrawn'}</span>}
            {(c.activityTypes ?? []).map(t => <span key={t} className="tag">{activityTypeLabel(t)}</span>)}
            {(c.audiences ?? []).map(x => <span key={x} className="tag">{audienceLabel(x)}</span>)}
          </div>
          <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '0.35rem' }}>{c.title}</h3>
          <p className="small" style={{ marginBottom: '0.5rem' }}>{c.description}</p>
          {c.lookingFor && <p className="small"><strong>Looking for:</strong> {c.lookingFor}</p>}
          <p className="muted small" style={{ marginTop: '0.5rem' }}>
            {c.postedBy.name}{c.department ? ` · ${departmentLabel(c.department)}` : ''} · posted {relative(c.createdAt)}
            {live ? ` · expires ${formatDate(c.expiresAt)}` : ` · expired ${formatDate(c.expiresAt)}`}
          </p>
        </div>
        <div className="stack" style={{ gap: '0.4rem', alignItems: 'flex-end' }}>
          <a className="btn btn--ghost btn--sm" href={`mailto:${c.postedBy.email}?subject=${encodeURIComponent(`Collaboration board: ${c.title}`)}`}>
            Contact {c.postedBy.name.split(' ')[0]}
          </a>
          {canManage && (
            <div className="cluster" style={{ gap: '0.35rem' }}>
              <button className="btn btn--ghost btn--sm" onClick={onEdit}>{isFSE ? 'Edit (admin)' : 'Edit'}</button>
              {live && c.status === 'open' && <button className="btn btn--ghost btn--sm" onClick={onFilled}>Mark filled</button>}
              {live && c.status === 'open' && <button className="btn btn--ghost btn--sm" onClick={onWithdraw}>Withdraw</button>}
              {!live && onExtend && <button className="btn btn--ghost btn--sm" onClick={onExtend}>Re-open for {DEFAULT_EXPIRY_DAYS} days</button>}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/* ---------------- Post / edit form ---------------- */

function PostForm({ initial, store, actorEmail, actorName, actorDept, actorIsFSE, onCancel, onSave }: {
  initial?: CollaborationRequest; store: Store;
  actorEmail: string; actorName: string; actorDept?: DepartmentId; actorIsFSE: boolean;
  onCancel: () => void; onSave: (c: CollaborationRequest) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [lookingFor, setLookingFor] = useState(initial?.lookingFor ?? '');
  const [department, setDepartment] = useState<DepartmentId | ''>(initial?.department ?? actorDept ?? '');
  const [types, setTypes] = useState<ActivityTypeId[]>(initial?.activityTypes ?? []);
  const [audiences, setAudiences] = useState<AudienceTypeId[]>(initial?.audiences ?? []);
  const [activityId, setActivityId] = useState(initial?.activityId ?? '');
  const [expires, setExpires] = useState(
    (initial?.expiresAt ?? new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 86400000).toISOString()).slice(0, 10));
  const [busy, setBusy] = useState(false);

  // Only YOUR OWN activities are offered for linking — the link is
  // public on the board, the record behind it stays contributor-only.
  const myActivities = (store.items ?? []).filter(a =>
    a.contributors.some(cb => cb.person.email === (initial?.postedBy.email ?? actorEmail)));

  const canSave = title.trim().length > 2 && description.trim().length > 5 && expires;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    const now = new Date().toISOString();
    const post: CollaborationRequest = {
      id: initial?.id ?? uid('col'),
      title: title.trim(), description: description.trim(),
      lookingFor: lookingFor.trim() || undefined,
      postedBy: initial?.postedBy ?? { name: actorName, email: actorEmail, department: actorDept },
      department: department || undefined,
      activityTypes: types.length ? types : undefined,
      audiences: audiences.length ? audiences : undefined,
      activityId: activityId || undefined,
      expiresAt: new Date(expires).toISOString(),
      status: initial?.status ?? 'open',
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
    };
    await onSave(post);
    setBusy(false);
  }

  const toggle = <T,>(list: T[], v: T, set: (x: T[]) => void) =>
    set(list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  return (
    <div className="card" style={{ marginBottom: '1.5rem' }}>
      <div className="form">
        <h3 style={{ fontSize: 'var(--fs-600)' }}>{initial ? (actorIsFSE && initial.postedBy.email !== actorEmail ? `Edit post (admin) — posted by ${initial.postedBy.name}` : 'Edit your post') : 'Post a request for collaboration'}</h3>
        {!initial && <p className="form__hint">This will be visible to staff across the Faculty until it expires. Say what you're doing and what help you're after — you can edit or withdraw it any time.</p>}
        <div className="form__group">
          <label htmlFor="col-title">Title</label>
          <input id="col-title" className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Volunteers wanted for schools challenge day" />
        </div>
        <div className="form__group">
          <label htmlFor="col-desc">What's the activity or idea?</label>
          <textarea id="col-desc" className="input" value={description} onChange={e => setDescription(e.target.value)} />
        </div>
        <div className="form__group">
          <label htmlFor="col-look">What are you looking for?</label>
          <input id="col-look" className="input" value={lookingFor} onChange={e => setLookingFor(e.target.value)} placeholder="Skills, time, kit, a partner department…" />
        </div>
        <div className="form__row">
          <div className="form__group">
            <label htmlFor="col-dept">Department</label>
            <select id="col-dept" className="input" value={department} onChange={e => setDepartment(e.target.value as DepartmentId | '')}>
              <option value="">Not specified</option>
              {DEPARTMENTS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </div>
          <div className="form__group">
            <label htmlFor="col-exp">Visible until</label>
            <input id="col-exp" type="date" className="input" value={expires} onChange={e => setExpires(e.target.value)} />
          </div>
        </div>
        <div className="form__group">
          <span className="flabel">Kind of activity <span className="muted">(optional — helps the right people find it)</span></span>
          <div className="chips">
            {ACTIVITY_TYPES.map(t => (
              <button key={t.id} type="button" className="chip-toggle" aria-pressed={types.includes(t.id)} onClick={() => toggle(types, t.id, setTypes)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="form__group">
          <span className="flabel">Audience <span className="muted">(optional)</span></span>
          <div className="chips">
            {AUDIENCE_TYPES.map(x => (
              <button key={x.id} type="button" className="chip-toggle" aria-pressed={audiences.includes(x.id)} onClick={() => toggle(audiences, x.id, setAudiences)}>{x.label}</button>
            ))}
          </div>
        </div>
        {myActivities.length > 0 && (
          <div className="form__group">
            <label htmlFor="col-act">Link one of {initial && initial.postedBy.email !== actorEmail ? 'their' : 'your'} activity records <span className="muted">(optional — the record itself stays private)</span></label>
            <select id="col-act" className="input" value={activityId} onChange={e => setActivityId(e.target.value)}>
              <option value="">No link</option>
              {myActivities.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
            </select>
          </div>
        )}
        <div className="cluster">
          <button className="btn btn--primary" disabled={!canSave || busy} onClick={save}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Post to the board'}</button>
          <button className="btn btn--ghost" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
