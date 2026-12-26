import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TableWrap } from '../components/TableWrap';
import type { Store } from '../store';
import type { Activity, Stage, DepartmentId, ActivityTypeId, AudienceTypeId } from '../data/types';
import { leadOf } from '../data/types';
import { STAGE_META, STAGE_ORDER, DEPARTMENTS, ACTIVITY_TYPES, AUDIENCE_TYPES, departmentLabel, activityTypeLabel, resolveHebci } from '../data/vocabularies';
import { StageChip } from '../components/StageRail';
import { ApprovalBadge } from '../components/ActivityCard';
import { gateOf, evaluationOverdue, eventHasPassed, eventDateOf, needsReachConfirmation } from '../lifecycle/engine';
import { reachOf } from '../lifecycle/metrics';
import { isTerminal } from '../data/api';
import { formatDate } from '../lib/format';
import { useSettings } from '../lib/useSettings';
import { Loading } from './MyActivities';

/* The operational table. Opens filtered when arrived at from a dashboard
   tile (?queue=support|closure|overdue|deliverlog|sentback or ?stage=).
   ALL filter + sort state lives in the URL (v0.3.0), so any view is
   shareable / bookmarkable — the precursor to saved segments — and the
   filtered set exports to CSV (the precursor to configurable exports). */

type QueuePreset = 'support' | 'closure' | 'overdue' | 'deliverlog' | 'sentback' | null;
type SortKey = 'title' | 'lead' | 'department' | 'type' | 'stage' | 'event' | 'updated';

const STAGE_RANK = new Map<Stage, number>(
  (STAGE_ORDER as Stage[]).concat('cancelled').map((s, i) => [s, i]),
);

export function AllActivities({ store }: { store: Store }) {
  const { items } = store;
  const [params, setParams] = useSearchParams();
  const { evalWindow } = useSettings();

  const queue = (params.get('queue') as QueuePreset) ?? null;
  const dept = (params.get('dept') as DepartmentId | null) ?? '';
  const type = (params.get('type') as ActivityTypeId | null) ?? '';
  const aud = (params.get('aud') as AudienceTypeId | null) ?? '';
  const stage = (params.get('stage') as Stage | null) ?? '';
  const hebciOnly = params.get('hebci') === '1';
  const heatOnly = params.get('heat') === '1';
  const reachOnly = params.get('reach') === '1';
  const text = params.get('q') ?? '';
  const scope = (params.get('scope') as 'live' | 'all' | 'terminal' | null) ?? (queue ? 'all' : 'live');
  const sortKey = (params.get('sort') as SortKey | null) ?? 'updated';
  const sortDir = params.get('dir') === 'asc' ? 'asc' : 'desc';

  /** Patch one URL param, dropping empties. `replace` keeps typing in
   *  the search box from flooding the history. */
  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }
  function setSort(key: SortKey) {
    const next = new URLSearchParams(params);
    if (sortKey === key) next.set('dir', sortDir === 'asc' ? 'desc' : 'asc');
    else { next.set('sort', key); next.set('dir', key === 'title' || key === 'lead' ? 'asc' : 'desc'); }
    setParams(next, { replace: true });
  }

  const filtered = useMemo(() => {
    if (!items) return [];
    const rows = items.filter(a => {
      if (queue === 'support' && gateOf(a) !== 'support') return false;
      if (queue === 'closure' && gateOf(a) !== 'closure') return false;
      if (queue === 'overdue' && !evaluationOverdue(a, evalWindow)) return false;
      if (queue === 'deliverlog' && !(a.stage === 'deliver' && eventHasPassed(a) && !a.report)) return false;
      if (queue === 'sentback' && !(a.approval === 'changes_requested' && !isTerminal(a))) return false;
      if (!queue) {
        if (scope === 'live' && isTerminal(a)) return false;
        if (scope === 'terminal' && !isTerminal(a)) return false;
      }
      if (dept && a.department !== dept) return false;
      if (type && a.activityType !== type) return false;
      if (aud && !a.audiences.includes(aud)) return false;
      if (stage && a.stage !== stage) return false;
      if (hebciOnly && !resolveHebci(a).eligible) return false;
      if (heatOnly && !a.heatEligible) return false;
      if (reachOnly && !needsReachConfirmation(a)) return false;
      if (text) {
        const t = text.toLowerCase();
        const hit = a.title.toLowerCase().includes(t)
          || a.contributors.some(c => c.person.name.toLowerCase().includes(t))
          || (a.scoping?.partners ?? '').toLowerCase().includes(t);
        if (!hit) return false;
      }
      return true;
    });
    const cmp = comparators[sortKey];
    rows.sort((x, y) => (sortDir === 'asc' ? cmp(x, y) : cmp(y, x)));
    return rows;
  }, [items, queue, scope, dept, type, aud, stage, hebciOnly, heatOnly, reachOnly, text, evalWindow, sortKey, sortDir]);

  if (!items) return <Loading />;

  const queueTitle: Record<string, string> = {
    support: 'Support requests', closure: 'Evaluations to sign off',
    overdue: 'Overdue evaluations', deliverlog: 'Awaiting delivery notes',
    sentback: 'Awaiting resubmission',
  };

  function clearQueue() { setParams({}); }

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Title', 'Lead', 'Lead email', 'Department', 'Type', 'Stage', 'Approval', 'Planned date', 'Delivered date', 'Reached in person', 'In person basis', 'Reached online', 'Earlier reach figure to confirm', 'Amount requested (£)', 'HE-BCI eligible', 'HEAT in scope', 'HEAT uploaded', 'Created', 'Updated'];
    const lines = filtered.map(a => [
      a.title, leadOf(a).name, leadOf(a).email, departmentLabel(a.department),
      activityTypeLabel(a.activityType), STAGE_META[a.stage].label, a.approval,
      a.plannedDate ?? '', a.deliver?.eventDate ?? '',
      reachOf(a).inPerson ?? '', a.deliver?.attendanceBasis ?? '', reachOf(a).online ?? '',
      a.deliver?.legacyReach ?? '', a.deliver?.amountRequested ?? '',
      resolveHebci(a).eligible ? 'yes' : 'no',
      a.heatEligible ? 'yes' : 'no',
      a.heatEligible ? (a.deliver?.heat?.uploadedToHeat ? (a.deliver.heat.uploadDate ?? 'yes') : 'no') : '',
      a.createdAt, a.updatedAt,
    ].map(esc).join(','));
    const csv = [header.map(esc).join(','), ...lines].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `engagement-activities-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="container page">
      <div className="page__head">
        <span className="eyebrow">FSE Engagement · back office</span>
        <h1 className="page__title">{queue ? queueTitle[queue] : 'All activities'}</h1>
        <p className="page__lead">
          {queue ? 'Filtered to this queue. ' : 'Every engagement activity across the Faculty. '}
          Filter, sort by any column, and export the current view. The address bar carries the view — share the link to share the filter.
        </p>
        {queue && <p style={{ marginTop: '0.75rem' }}><button className="btn btn--ghost btn--sm" onClick={clearQueue}>← Show all activities</button></p>}
      </div>

      {!queue && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <div className="filters">
            <div className="field"><label htmlFor="f-text">Search</label><input id="f-text" className="input" value={text} placeholder="Title, person, partner…" onChange={e => setParam('q', e.target.value)} /></div>
            <div className="field"><label htmlFor="f-scope">Show</label>
              <select id="f-scope" className="input" value={scope} onChange={e => setParam('scope', e.target.value)}>
                <option value="live">In flight</option><option value="terminal">Closed &amp; cancelled</option><option value="all">Everything</option>
              </select>
            </div>
            <div className="field"><label htmlFor="f-stage">Stage</label>
              <select id="f-stage" className="input" value={stage} onChange={e => setParam('stage', e.target.value)}>
                <option value="">Any</option>{STAGE_ORDER.concat('cancelled').map(s => <option key={s} value={s}>{STAGE_META[s as Stage].label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="f-dept">Department</label>
              <select id="f-dept" className="input" value={dept} onChange={e => setParam('dept', e.target.value)}>
                <option value="">Any</option>{DEPARTMENTS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="f-type">Type</label>
              <select id="f-type" className="input" value={type} onChange={e => setParam('type', e.target.value)}>
                <option value="">Any</option>{ACTIVITY_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="f-aud">Audience</label>
              <select id="f-aud" className="input" value={aud} onChange={e => setParam('aud', e.target.value)}>
                <option value="">Any</option>{AUDIENCE_TYPES.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </div>
          </div>
          <div className="cluster" style={{ marginTop: '0.75rem', gap: '1.25rem' }}>
            <label className="checkline" style={{ margin: 0 }}><input type="checkbox" checked={hebciOnly} onChange={e => setParam('hebci', e.target.checked ? '1' : '')} /><span>HE-BCI eligible only</span></label>
            <label className="checkline" style={{ margin: 0 }}><input type="checkbox" checked={heatOnly} onChange={e => setParam('heat', e.target.checked ? '1' : '')} /><span>HEAT in scope only</span></label>
            <label className="checkline" style={{ margin: 0 }}><input type="checkbox" checked={reachOnly} onChange={e => setParam('reach', e.target.checked ? '1' : '')} /><span>Reach to confirm only</span></label>
          </div>
        </div>
      )}

      <div className="spread" style={{ marginBottom: '0.75rem' }}>
        <p className="muted small">{filtered.length} {filtered.length === 1 ? 'activity' : 'activities'}</p>
        {filtered.length > 0 && <button className="btn btn--ghost btn--sm" onClick={exportCsv}>Export CSV ({filtered.length})</button>}
      </div>

      {filtered.length === 0 ? (
        <div className="empty"><h3>Nothing matches</h3><p className="muted">Try widening the filters.</p></div>
      ) : (
        <TableWrap>
          <table className="data">
            <thead>
              <tr>
                <SortTh label="Activity" k="title" cur={sortKey} dir={sortDir} onSort={setSort} />
                <SortTh label="Lead" k="lead" cur={sortKey} dir={sortDir} onSort={setSort} />
                <SortTh label="Department" k="department" cur={sortKey} dir={sortDir} onSort={setSort} />
                <SortTh label="Type" k="type" cur={sortKey} dir={sortDir} onSort={setSort} />
                <SortTh label="Stage" k="stage" cur={sortKey} dir={sortDir} onSort={setSort} />
                <th>Status</th>
                <SortTh label="Event" k="event" cur={sortKey} dir={sortDir} onSort={setSort} />
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => (
                <tr key={a.id}>
                  <td><Link to={`/activity/${a.id}`}>{a.title}</Link></td>
                  <td className="muted">{leadOf(a).name}</td>
                  <td>{departmentLabel(a.department)}</td>
                  <td className="muted">{activityTypeLabel(a.activityType)}</td>
                  <td><StageChip stage={a.stage} /></td>
                  <td><ApprovalBadge a={a} evalWindow={evalWindow} /></td>
                  <td className="muted">{formatDate(eventDateOf(a))}</td>
                  <td><Link to={`/activity/${a.id}`} className="btn btn--ghost btn--sm">Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}
    </div>
  );
}

/* ---------------- Sorting ---------------- */

const byStr = (get: (a: Activity) => string) => (x: Activity, y: Activity) =>
  get(x).localeCompare(get(y), 'en-GB', { sensitivity: 'base' });
const byDate = (get: (a: Activity) => string | undefined) => (x: Activity, y: Activity) => {
  const gx = get(x), gy = get(y);
  if (!gx && !gy) return 0;
  if (!gx) return -1;               // undated first in asc, last in desc
  if (!gy) return 1;
  return new Date(gx).getTime() - new Date(gy).getTime();
};

const comparators: Record<SortKey, (x: Activity, y: Activity) => number> = {
  title: byStr(a => a.title),
  lead: byStr(a => leadOf(a).name),
  department: byStr(a => departmentLabel(a.department)),
  type: byStr(a => activityTypeLabel(a.activityType)),
  stage: (x, y) => (STAGE_RANK.get(x.stage) ?? 0) - (STAGE_RANK.get(y.stage) ?? 0),
  event: byDate(a => eventDateOf(a)),
  updated: byDate(a => a.updatedAt),
};

function SortTh({ label, k, cur, dir, onSort }: {
  label: string; k: SortKey; cur: SortKey; dir: 'asc' | 'desc'; onSort: (k: SortKey) => void;
}) {
  const active = cur === k;
  return (
    <th className="sortable" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
      onClick={() => onSort(k)} scope="col">
      {label}{active && <span className="dir" aria-hidden>{dir === 'asc' ? '▲' : '▼'}</span>}
    </th>
  );
}
