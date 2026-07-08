import type { Activity } from '../data/types';
import { eventDateOf } from '../lifecycle/engine';

/* ============================================================
   Reporting periods — the single biggest step from "interesting
   demo" to "useful to an engagement lead reviewing a year".

   Every number on Statistics is otherwise all-time. A period
   restricts the dataset BEFORE any KPI or heatmap is computed, so
   the whole page answers "…this year" / "…this range" consistently.
   The period lives in the URL (?period=ay2025 or ?from=&to=), so a
   view is shareable — the precursor to saved segments.

   Membership uses the activity's EFFECTIVE date: the delivered/actual
   date where known, otherwise the planned date, otherwise the created
   date (so an early idea still lands in the period it was logged in).
   The academic year runs 1 Aug – 31 Jul, matching the HE-BCI /
   HESA reporting year.
   ============================================================ */

export interface Period {
  id: string;                 // 'all' | 'ay2025' | 'custom'
  label: string;
  from?: string;              // ISO (inclusive)
  to?: string;                // ISO (exclusive upper bound)
}

export const ALL_TIME: Period = { id: 'all', label: 'All time' };

/** The academic year (1 Aug – 31 Jul) containing a date. */
function academicYearStart(d: Date): number {
  return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; // month 7 = August
}

/** An academic-year Period from its start year (e.g. 2025 → 2025/26). */
export function academicYear(startYear: number): Period {
  return {
    id: `ay${startYear}`,
    label: `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`,
    from: `${startYear}-08-01T00:00:00.000Z`,
    to: `${startYear + 1}-08-01T00:00:00.000Z`,
  };
}

/** A short list of academic years to offer: the current one and the
 *  two either side, newest first. */
export function academicYearOptions(now: Date = new Date()): Period[] {
  const cur = academicYearStart(now);
  return [cur + 1, cur, cur - 1, cur - 2].map(academicYear);
}

/** The date a record is attributed to for period membership. */
export function periodDateOf(a: Activity): string {
  return eventDateOf(a) ?? a.createdAt;
}

export function inPeriod(a: Activity, p: Period): boolean {
  if (!p.from && !p.to) return true;
  const t = new Date(periodDateOf(a)).getTime();
  if (p.from && t < new Date(p.from).getTime()) return false;
  if (p.to && t >= new Date(p.to).getTime()) return false;
  return true;
}

export function filterByPeriod(items: Activity[], p: Period): Activity[] {
  return p.from || p.to ? items.filter(a => inPeriod(a, p)) : items;
}

/** Resolve a Period from URL params (?period= / ?from= / ?to=). */
export function periodFromParams(params: URLSearchParams, now: Date = new Date()): Period {
  const id = params.get('period');
  if (id === 'custom') {
    const from = params.get('from') || undefined;
    const to = params.get('to') || undefined;
    const fmt = (s?: string) => (s ? new Date(s).toLocaleDateString('en-GB') : '…');
    return {
      id: 'custom',
      label: `${fmt(from)} – ${fmt(to)}`,
      from: from ? new Date(from).toISOString() : undefined,
      // make the upper bound inclusive of the chosen day
      to: to ? new Date(new Date(to).getTime() + 86400000).toISOString() : undefined,
    };
  }
  if (id && id.startsWith('ay')) {
    const start = Number(id.slice(2));
    if (!Number.isNaN(start)) return academicYear(start);
  }
  void now;
  return ALL_TIME;
}
