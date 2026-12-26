import { useMemo, useState } from 'react';
import { TableWrap } from '../components/TableWrap';
import type { Store } from '../store';
import type {
  Resource, ResourceKind, ResourceTargeting, Stage,
  ActivityTypeId, AudienceTypeId, StrategicPriorityId, StrategicPriority,
} from '../data/types';
import {
  ACTIVITY_TYPES, AUDIENCE_TYPES, STAGE_META, activityTypeLabel, audienceLabel, priorityLabel,
} from '../data/vocabularies';
import { db } from '../data/api';
import { uid } from '../lib/format';
import { Loading } from './MyActivities';

/* ============================================================
   Guidance library — FSE back-office CRUD for the resources
   collection (backlog §A0 R-crud). This is what keeps the value-
   exchange alive: the catalogue of documents, tools, policies and
   links delivered at each stage is maintained HERE as data, matched
   by the declarative targeting model in src/lifecycle/guidance.ts
   (empty = matches everything; populated fields AND together).
   docs/RESOURCE_PLAN.md remains the editorial plan; this screen is
   where it becomes real.
   ============================================================ */

const KINDS: { id: ResourceKind; label: string }[] = [
  { id: 'guide', label: 'Guide' }, { id: 'template', label: 'Template' },
  { id: 'policy', label: 'Policy' }, { id: 'tool', label: 'Tool' },
  { id: 'case_study', label: 'Case study' }, { id: 'link', label: 'Link' },
];

const TARGET_STAGES: Stage[] = ['scoping', 'plan', 'deliver', 'report'];

export function Resources({ store }: { store: Store }) {
  const { resources, priorities } = store;
  const [editing, setEditing] = useState<Resource | 'new' | null>(null);
  const [filter, setFilter] = useState('');

  const list = useMemo(() => {
    const t = filter.trim().toLowerCase();
    return (resources ?? [])
      .filter(r => !t || r.title.toLowerCase().includes(t) || r.summary.toLowerCase().includes(t))
      .sort((a, b) => Number(b.status === 'placeholder') - Number(a.status === 'placeholder')
        || a.title.localeCompare(b.title, 'en-GB'));
  }, [resources, filter]);

  if (!resources) return <Loading />;

  const placeholders = resources.filter(r => r.status === 'placeholder').length;

  async function save(r: Resource) {
    if (resources!.some(x => x.id === r.id)) await db.resources.update(r.id, r);
    else await db.resources.create(r);
    await store.refresh();
    setEditing(null);
  }
  async function remove(r: Resource) {
    if (!window.confirm(`Delete “${r.title}” from the guidance library? Submitters will stop seeing it immediately.`)) return;
    await db.resources.remove(r.id);
    await store.refresh();
  }

  return (
    <div className="container page">
      <div className="page__head">
        <span className="eyebrow">FSE Engagement · back office</span>
        <h1 className="page__title">Guidance library</h1>
        <p className="page__lead">
          The documents, tools, policies and links submitters see beside each stage of their activity —
          maintained here as data, no code changes. Targeting decides who sees what: leave a field empty
          to match everything; anything you set must ALL match the activity.
          {placeholders > 0 && <> <strong>{placeholders} item{placeholders === 1 ? '' : 's'} still carry placeholder content</strong> — the editorial plan is docs/RESOURCE_PLAN.md.</>}
        </p>
      </div>

      <div className="spread" style={{ marginBottom: '1rem' }}>
        <input className="input" style={{ maxWidth: '320px' }} placeholder="Filter by title or summary…" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter resources" />
        <button className="btn btn--primary" onClick={() => setEditing('new')}>Add a resource</button>
      </div>

      {editing && (
        <ResourceForm
          initial={editing === 'new' ? undefined : editing}
          priorities={priorities ?? []}
          onCancel={() => setEditing(null)}
          onSave={save}
        />
      )}

      <TableWrap>
        <table className="data">
          <thead>
            <tr><th>Resource</th><th>Kind</th><th>Shown at</th><th>Shown for</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            {list.map(r => (
              <tr key={r.id}>
                <td>
                  <strong>{r.title}</strong>
                  <div className="row-sub">{r.summary}</div>
                </td>
                <td>{KINDS.find(k => k.id === r.kind)?.label}</td>
                <td className="small">{r.targeting.stages?.length ? r.targeting.stages.map(s => STAGE_META[s].short).join(', ') : 'Every stage'}</td>
                <td className="small">{describeTargeting(r.targeting, priorities ?? [])}</td>
                <td>{r.status === 'live'
                  ? <span className="badge badge--muted">Live</span>
                  : <span className="badge badge--attention">Placeholder</span>}</td>
                <td>
                  <div className="cluster" style={{ gap: '0.35rem', justifyContent: 'flex-end' }}>
                    <button className="btn btn--ghost btn--sm" onClick={() => setEditing(r)}>Edit</button>
                    <button className="btn btn--ghost btn--sm" onClick={() => remove(r)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}

function describeTargeting(t: ResourceTargeting, priorities: StrategicPriority[]): string {
  const bits: string[] = [];
  if (t.activityTypes?.length) bits.push(t.activityTypes.map(activityTypeLabel).join(' / '));
  if (t.audiences?.length) bits.push(`audiences: ${t.audiences.map(audienceLabel).join(', ')}`);
  if (t.themes?.length) bits.push(`priorities: ${t.themes.map(id => priorityLabel(id, priorities)).join(', ')}`);
  if (t.supportRequested !== undefined) bits.push(t.supportRequested ? 'support requested' : 'no support requested');
  if (t.priorityAudienceOnly) bits.push('priority-audience activities');
  return bits.length ? bits.join(' · ') : 'Everything';
}

/* ---------------- Editor ---------------- */

function ResourceForm({ initial, priorities, onCancel, onSave }: {
  initial?: Resource; priorities: StrategicPriority[];
  onCancel: () => void; onSave: (r: Resource) => Promise<void>;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [summary, setSummary] = useState(initial?.summary ?? '');
  const [kind, setKind] = useState<ResourceKind>(initial?.kind ?? 'guide');
  const [status, setStatus] = useState<Resource['status']>(initial?.status ?? 'placeholder');
  const [body, setBody] = useState(initial?.body ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [stages, setStages] = useState<Stage[]>(initial?.targeting.stages ?? []);
  const [types, setTypes] = useState<ActivityTypeId[]>(initial?.targeting.activityTypes ?? []);
  const [audiences, setAudiences] = useState<AudienceTypeId[]>(initial?.targeting.audiences ?? []);
  const [themes, setThemes] = useState<StrategicPriorityId[]>(initial?.targeting.themes ?? []);
  const [support, setSupport] = useState<'' | 'yes' | 'no'>(
    initial?.targeting.supportRequested === undefined ? '' : initial.targeting.supportRequested ? 'yes' : 'no');
  const [priorityOnly, setPriorityOnly] = useState(initial?.targeting.priorityAudienceOnly ?? false);
  const [busy, setBusy] = useState(false);

  const toggle = <T,>(list: T[], v: T, set: (x: T[]) => void) =>
    set(list.includes(v) ? list.filter(x => x !== v) : [...list, v]);

  const canSave = title.trim().length > 2 && summary.trim().length > 2;

  async function save() {
    if (!canSave) return;
    setBusy(true);
    const now = new Date().toISOString();
    const targeting: ResourceTargeting = {
      ...(stages.length ? { stages } : {}),
      ...(types.length ? { activityTypes: types } : {}),
      ...(audiences.length ? { audiences } : {}),
      ...(themes.length ? { themes } : {}),
      ...(support !== '' ? { supportRequested: support === 'yes' } : {}),
      ...(priorityOnly ? { priorityAudienceOnly: true } : {}),
    };
    await onSave({
      id: initial?.id ?? uid('res'),
      title: title.trim(), summary: summary.trim(), kind, status,
      body: body.trim() || undefined, url: url.trim() || undefined,
      targeting,
      createdAt: initial?.createdAt ?? now, updatedAt: now,
    });
    setBusy(false);
  }

  return (
    <div className="card" style={{ marginBottom: '1.5rem' }}>
      <div className="form">
        <h3 style={{ fontSize: 'var(--fs-600)' }}>{initial ? 'Edit resource' : 'New resource'}</h3>
        <div className="form__row">
          <div className="form__group">
            <label htmlFor="res-title">Title</label>
            <input id="res-title" className="input" value={title} onChange={e => setTitle(e.target.value)} />
          </div>
          <div className="form__group">
            <label htmlFor="res-kind">Kind</label>
            <select id="res-kind" className="input" value={kind} onChange={e => setKind(e.target.value as ResourceKind)}>
              {KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </div>
        </div>
        <div className="form__group">
          <label htmlFor="res-summary">Summary <span className="muted">(the one-liner in the panel)</span></label>
          <input id="res-summary" className="input" value={summary} onChange={e => setSummary(e.target.value)} />
        </div>
        <div className="form__group">
          <label htmlFor="res-body">Inline guidance <span className="muted">(optional — shown when the submitter clicks Read)</span></label>
          <textarea id="res-body" className="input" style={{ minHeight: '110px' }} value={body} onChange={e => setBody(e.target.value)} />
        </div>
        <div className="form__row">
          <div className="form__group">
            <label htmlFor="res-url">External link <span className="muted">(optional — verify before Stage 2)</span></label>
            <input id="res-url" className="input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" />
          </div>
          <div className="form__group">
            <label htmlFor="res-status">Status</label>
            <select id="res-status" className="input" value={status} onChange={e => setStatus(e.target.value as Resource['status'])}>
              <option value="live">Live — content is usable now</option>
              <option value="placeholder">Placeholder — visible stub, content pending</option>
            </select>
          </div>
        </div>

        <span className="flabel">Targeting <span className="muted">— leave anything empty to match all</span></span>
        <div className="form__group">
          <span className="form__hint">Stages</span>
          <div className="chips">
            {TARGET_STAGES.map(s => (
              <button key={s} type="button" className="chip-toggle" aria-pressed={stages.includes(s)} onClick={() => toggle(stages, s, setStages)}>{STAGE_META[s].label}</button>
            ))}
          </div>
        </div>
        <div className="form__group">
          <span className="form__hint">Activity types</span>
          <div className="chips">
            {ACTIVITY_TYPES.map(t => (
              <button key={t.id} type="button" className="chip-toggle" aria-pressed={types.includes(t.id)} onClick={() => toggle(types, t.id, setTypes)}>{t.label}</button>
            ))}
          </div>
        </div>
        <div className="form__group">
          <span className="form__hint">Audiences</span>
          <div className="chips">
            {AUDIENCE_TYPES.map(x => (
              <button key={x.id} type="button" className="chip-toggle" aria-pressed={audiences.includes(x.id)} onClick={() => toggle(audiences, x.id, setAudiences)}>{x.label}</button>
            ))}
          </div>
        </div>
        <div className="form__group">
          <span className="form__hint">Strategic priorities</span>
          <div className="chips">
            {priorities.map(x => (
              <button key={x.id} type="button" className="chip-toggle" aria-pressed={themes.includes(x.id)} onClick={() => toggle(themes, x.id, setThemes)}>{x.label}</button>
            ))}
          </div>
        </div>
        <div className="form__row">
          <div className="form__group">
            <label htmlFor="res-support">FSE support requested?</label>
            <select id="res-support" className="input" value={support} onChange={e => setSupport(e.target.value as typeof support)}>
              <option value="">Either</option>
              <option value="yes">Only when support IS requested</option>
              <option value="no">Only when support is NOT requested</option>
            </select>
          </div>
          <label className="checkline" style={{ alignSelf: 'end' }}>
            <input type="checkbox" checked={priorityOnly} onChange={e => setPriorityOnly(e.target.checked)} />
            <span>Only priority-audience activities</span>
          </label>
        </div>

        <div className="cluster">
          <button className="btn btn--primary" disabled={!canSave || busy} onClick={save}>{busy ? 'Saving…' : 'Save resource'}</button>
          <button className="btn btn--ghost" type="button" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
