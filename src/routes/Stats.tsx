import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Store } from '../store';
import type { Activity, Stage, DepartmentId } from '../data/types';
import { DEPARTMENTS, ACTIVITY_TYPES, AUDIENCE_TYPES, STAGE_META, STAGE_ORDER, departmentLabel, audienceLabel, activityTypeLabel, resolveHebci } from '../data/vocabularies';
import { isTerminal } from '../data/api';
import {
  evaluatedWithinWindow, loggedPreDelivery, approvalTurnaroundDays, median, sumReach,
  aggregateCoreResponses,
} from '../lifecycle/metrics';
import { compact } from '../lib/format';
import { useSettings } from '../lib/useSettings';
import { academicYearOptions, periodFromParams, filterByPeriod, ALL_TIME } from '../lib/period';
import { Loading } from './MyActivities';

/* Reporting view. Headline counts, reach, the brief's SUCCESS-CRITERIA
   KPIs (v0.3.0 — evaluated-within-window, logged-pre-delivery,
   approval turnaround from the audit trail, cancellation rate),
   breakdowns by type and audience, and a department × stage heatmap
   whose cells drill through to the filtered All-activities table.
   All computed client-side from the same records. */

export function Stats({ store }: { store: Store }) {
  const { items } = store;
  const { evalWindow } = useSettings();
  const [params, setParams] = useSearchParams();

  const period = useMemo(() => periodFromParams(params), [params]);
  const ayOptions = useMemo(() => academicYearOptions(), []);
  const scoped = useMemo(() => items ? filterByPeriod(items, period) : null, [items, period]);
  const s = useMemo(() => scoped ? summarise(scoped, evalWindow) : null, [scoped, evalWindow]);
  if (!items || !scoped || !s) return <Loading />;

  const maxHeat = Math.max(1, ...s.heat.flatMap(row => row.cells.map(c => c.count)));

  function setPeriod(id: string) {
    const next = new URLSearchParams(params);
    if (id === 'all') { next.delete('period'); next.delete('from'); next.delete('to'); }
    else if (id === 'custom') next.set('period', 'custom');
    else { next.set('period', id); next.delete('from'); next.delete('to'); }
    setParams(next, { replace: true });
  }
  function setCustom(key: 'from' | 'to', value: string) {
    const next = new URLSearchParams(params);
    next.set('period', 'custom');
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  }

  return (
    <div className="container page">
      <div className="page__head spread" style={{ alignItems: 'flex-start' }}>
        <div>
          <span className="eyebrow">FSE Engagement · back office</span>
          <h1 className="page__title">Statistics</h1>
          <p className="page__lead">Engagement across the Faculty at a glance — volume, reach and spread, measured against the programme's success criteria. Categorised by department, audience and activity type, with a stage heatmap to show where the pipeline sits.</p>
        </div>
        <div className="field">
          <label htmlFor="period">Reporting period</label>
          <select id="period" className="input" value={period.id} onChange={e => setPeriod(e.target.value)}>
            <option value="all">All time</option>
            <optgroup label="Academic year (1 Aug – 31 Jul)">
              {ayOptions.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </optgroup>
            <option value="custom">Custom range…</option>
          </select>
        </div>
      </div>

      {period.id === 'custom' && (
        <div className="card" style={{ marginBottom: '1.25rem' }}>
          <div className="filters">
            <div className="field"><label htmlFor="from">From</label><input id="from" type="date" className="input" value={params.get('from') ?? ''} onChange={e => setCustom('from', e.target.value)} /></div>
            <div className="field"><label htmlFor="to">To</label><input id="to" type="date" className="input" value={params.get('to') ?? ''} onChange={e => setCustom('to', e.target.value)} /></div>
          </div>
        </div>
      )}

      {period.id !== ALL_TIME.id && (
        <p className="muted small" style={{ marginTop: '-0.5rem', marginBottom: '1.25rem' }}>
          Showing <strong>{period.label}</strong> · {s.total} of {items.length} activities fall in this period (by delivered, planned or logged date). <button className="btn btn--ghost btn--sm" onClick={() => setPeriod('all')}>Clear</button>
        </p>
      )}

      <div className="tiles">
        <Stat label="Activities" value={String(s.total)} sub={`${s.live} in flight · ${s.closed} closed`} />
        <Stat label="Reached in person" value={compact(s.reach.inPerson)} sub={`Attendance on ${s.reach.inPersonRecords} ${s.reach.inPersonRecords === 1 ? 'record' : 'records'}`} />
        <Stat label="Reached online" value={compact(s.reach.online)} sub={`Online, broadcast or print, on ${s.reach.onlineRecords} ${s.reach.onlineRecords === 1 ? 'record' : 'records'}`} />
        <Stat label="Priority-audience activities" value={String(s.priority)} sub={`${pct(s.priority, s.total)} of all activity`} />
        <Stat label="Closed & reportable" value={String(s.closed)} sub="Signed off and locked" />
      </div>

      <p className="muted small" style={{ marginTop: '0.75rem' }}>
        In person and online are kept apart because the same people may be in both.
        {s.reach.toConfirm > 0 && <> <Link to="/activities?scope=all&reach=1">{s.reach.toConfirm} {s.reach.toConfirm === 1 ? 'record has' : 'records have'} an earlier reach figure waiting for the lead to confirm</Link>, not counted here.</>}
      </p>

      {/* Success criteria (from the brief) */}
      <section className="section">
        <div className="section__head">
          <h2 className="section__title">Success criteria</h2>
          <span className="muted small">Targets from the programme brief · turnaround computed from the audit trail</span>
        </div>
        <div className="tiles">
          <Stat
            label={`Evaluated within ${evalWindow} days`}
            value={pct(s.evalKpi.within, s.evalKpi.measured)}
            sub={`Target ≥ 80% · ${s.evalKpi.measured} delivered ${s.evalKpi.measured === 1 ? 'activity' : 'activities'} measurable`}
          />
          <Stat
            label="Logged before delivery"
            value={pct(s.preKpi.pre, s.preKpi.measured)}
            sub={`Target ≥ 70% · of ${s.preKpi.measured} with an event date${s.preKpi.undated ? ` (${s.preKpi.undated} undated excluded)` : ''}`}
          />
          <Stat
            label="Median approval turnaround"
            value={s.turnaroundMedian === null ? '—' : `${round1(s.turnaroundMedian)}d`}
            sub={`Across ${s.turnaroundN} gate ${s.turnaroundN === 1 ? 'decision' : 'decisions'} (approve or send back)`}
          />
          <Stat
            label="Cancellation rate"
            value={pct(s.cancelled, s.total)}
            sub={`${s.cancelled} cancelled · kept on the record, out of the live pipeline`}
          />
        </div>
        <p className="muted small" style={{ marginTop: '0.5rem' }}>
          “Evaluated within the window” measures when the evaluation was <em>submitted</em> against the delivered date — the team's own sign-off time is measured separately by turnaround. Recently delivered activities still inside the window aren't counted either way.
        </p>
      </section>

      {/* Statutory-return readiness (v4) */}
      <section className="section">
        <div className="section__head">
          <h2 className="section__title">Statutory-return readiness</h2>
          <span className="muted small">HE-BCI (HESA Table 5) and HEAT scope · click through to the records</span>
        </div>
        <div className="tiles">
          <Link className="tile-link" to="/activities?scope=all&hebci=1"><Stat label="HE-BCI eligible" value={String(s.hebciEligible)} sub={`${pct(s.hebciEligible, s.total)} of activity · counts toward Table 5`} /></Link>
          <Link className="tile-link" to="/activities?scope=all&heat=1"><Stat label="HEAT in scope" value={String(s.heatEligible)} sub="Widening-participation activity tracked in HEAT" /></Link>
          <Link className="tile-link" to="/activities?scope=all&heat=1"><Stat label="HEAT admin outstanding" value={String(s.heatOutstanding)} sub="Delivered but not yet uploaded to HEAT" /></Link>
        </div>
        <p className="muted small" style={{ marginTop: '0.5rem' }}>
          No learner data is held here — HEAT participant data is collected on consent forms at the activity and lives in HEAT. Category and eligibility default mappings are a reading of Table 5 and should be checked against current HESA guidance before a real return.
        </p>
      </section>

      {/* Structured evaluation — Faculty-wide core answers (v0.5.0) */}
      {s.coreAgg.length > 0 && (
        <section className="section">
          <div className="section__head">
            <h2 className="section__title">Core evaluation answers</h2>
            <span className="muted small">The Faculty's common questions, aggregated across all evaluated activities (core set is a draft pending sign-off)</span>
          </div>
          <div className="tiles">
            {s.coreAgg.filter(q => q.kind !== 'text').map(q => (
              <Stat
                key={q.questionId}
                label={q.text}
                value={
                  q.kind === 'scale' ? (q.mean === undefined ? '—' : `${round1(q.mean)} / 5`)
                  : q.kind === 'yes_no' ? (q.yesShare === undefined ? '—' : `${Math.round(q.yesShare * 100)}% yes`)
                  : (q.total === undefined ? '—' : compact(q.total))
                }
                sub={`${q.answered} ${q.answered === 1 ? 'activity' : 'activities'} answered`}
              />
            ))}
          </div>
        </section>
      )}

      {/* Heatmap */}
      <section className="section">
        <div className="section__head"><h2 className="section__title">Activity heatmap</h2><span className="muted small">Department × stage · click a cell to open that slice</span></div>
        <div className="table-wrap" style={{ padding: '1rem' }}>
          <table className="heatmap">
            <thead>
              <tr><th className="row"></th>{STAGE_ORDER.map(st => <th key={st}>{STAGE_META[st].short}</th>)}<th>Total</th></tr>
            </thead>
            <tbody>
              {s.heat.filter(r => r.total > 0).map(row => (
                <tr key={row.dept}>
                  <th className="row">{departmentLabel(row.dept)}</th>
                  {row.cells.map(c => (
                    <td key={c.stage}>
                      <Link className="heat-link" to={`/activities?scope=all&stage=${c.stage}&dept=${row.dept}`}
                        aria-label={`${departmentLabel(row.dept)}, ${STAGE_META[c.stage].label}: ${c.count} — open in the table`}>
                        <div className="heat" data-stage={c.stage}
                          style={{ background: c.count === 0 ? 'rgba(40,29,43,0.04)' : mix(c.stage, c.count / maxHeat), color: c.count / maxHeat > 0.6 ? STAGE_META[c.stage].tx : 'var(--c-ink)' }}
                          title={`${departmentLabel(row.dept)} · ${STAGE_META[c.stage].label}: ${c.count}`}>
                          {c.count || ''}
                        </div>
                      </Link>
                    </td>
                  ))}
                  <td><div className="heat" style={{ background: 'transparent', fontWeight: 700 }}>{row.total}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Breakdowns */}
      <div className="form__row" style={{ marginTop: '3rem' }}>
        <BreakdownBars title="By activity type" rows={s.byType} />
        <BreakdownBars title="By audience" rows={s.byAudience} />
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="tile"><span className="tile__label">{label}</span><span className="tile__value">{value}</span><span className="tile__sub">{sub}</span></div>;
}

function BreakdownBars({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.count));
  const top = rows.filter(r => r.count > 0).sort((a, b) => b.count - a.count);
  return (
    <div className="card">
      <h3 style={{ fontSize: 'var(--fs-600)', marginBottom: '1rem' }}>{title}</h3>
      <div className="stack" style={{ gap: '0.6rem' }}>
        {top.map(r => (
          <div key={r.label}>
            <div className="spread" style={{ marginBottom: '3px' }}><span className="small">{r.label}</span><span className="small muted tnum">{r.count}</span></div>
            <div style={{ height: '10px', borderBottom: '1px solid var(--c-line-strong)' }}>
              <div style={{ width: `${(r.count / max) * 100}%`, height: '100%', background: 'var(--c-purple)' }} />
            </div>
          </div>
        ))}
        {top.length === 0 && <p className="muted small">No data yet.</p>}
      </div>
    </div>
  );
}

/* ---- number helpers ---- */
function pct(n: number, d: number) { return d === 0 ? '—' : `${Math.round((n / d) * 100)}%`; }
function round1(n: number) { return Math.round(n * 10) / 10; }

/** Blend a stage colour towards opaque by intensity (0–1) for the heatmap. */
function mix(stage: Stage, intensity: number): string {
  const map: Record<Stage, string> = {
    scoping: '122,69,230', plan: '9,118,113', deliver: '250,156,67',
    report: '249,89,32', closed: '29,189,102', cancelled: '150,96,125',
  };
  const alpha = 0.15 + intensity * 0.85;
  return `rgba(${map[stage]}, ${alpha.toFixed(2)})`;
}

/* ---- summary computation ---- */
function summarise(items: Activity[], evalWindow: number) {
  const total = items.length;
  const live = items.filter(a => !isTerminal(a)).length;
  const closed = items.filter(a => a.stage === 'closed').length;
  const cancelled = items.filter(a => a.stage === 'cancelled').length;
  const priority = items.filter(a => a.priorityAudience).length;
  const reach = sumReach(items);

  const evalKpi = evaluatedWithinWindow(items, evalWindow);
  const preKpi = loggedPreDelivery(items);
  const turnarounds = approvalTurnaroundDays(items);
  const turnaroundMedian = median(turnarounds);
  // v3: core evaluation answers aggregate Faculty-wide (matched against
  // each activity's own plan snapshot; custom questions stay local).
  const coreAgg = aggregateCoreResponses(items);

  // Statutory-return readiness (v4): HE-BCI Table 5 eligibility and
  // HEAT scope, with the outstanding-admin count for HEAT (eligible,
  // delivered, but not yet uploaded).
  const hebciEligible = items.filter(a => resolveHebci(a).eligible).length;
  const heatEligible = items.filter(a => a.heatEligible).length;
  const heatOutstanding = items.filter(a =>
    a.heatEligible && !!a.deliver && !a.deliver.heat?.uploadedToHeat).length;

  const byType = ACTIVITY_TYPES.map(t => ({ label: t.label, count: items.filter(a => a.activityType === t.id).length }));
  const byAudience = AUDIENCE_TYPES.map(x => ({ label: x.label, count: items.filter(a => a.audiences.includes(x.id)).length }));

  const heat = DEPARTMENTS.map(d => {
    const cells = STAGE_ORDER.map(st => ({
      stage: st as Stage,
      count: items.filter(a => a.department === d.id && a.stage === st).length,
    }));
    return { dept: d.id as DepartmentId, cells, total: cells.reduce((s, c) => s + c.count, 0) };
  });

  return {
    total, live, closed, cancelled, priority, reach,
    evalKpi, preKpi, turnaroundMedian, turnaroundN: turnarounds.length,
    coreAgg, byType, byAudience, heat,
    hebciEligible, heatEligible, heatOutstanding,
  };
}

export { activityTypeLabel, audienceLabel };
