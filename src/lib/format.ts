/* en-GB formatting + tiny id helper. Kept trivial and dependency-free. */

export function uid(prefix = 'act'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

const dtf = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dtfLong = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const dtfTime = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const formatDate = (iso?: string) => (iso ? dtf.format(new Date(iso)) : '—');
export const formatDateLong = (iso?: string) => (iso ? dtfLong.format(new Date(iso)) : '—');
export const formatDateTime = (iso?: string) => (iso ? dtfTime.format(new Date(iso)) : '—');

/** "3 days ago", "in 2 weeks", "today". */
export function relative(iso?: string): string {
  if (!iso) return '—';
  const diff = Math.round((new Date(iso).getTime() - Date.now()) / 86400000);
  const rtf = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' });
  if (Math.abs(diff) >= 14) return rtf.format(Math.round(diff / 7), 'week');
  return rtf.format(diff, 'day');
}

export const compact = (n: number) =>
  new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Effort is captured in DAYS for HE-BCI consistency (1 day = 8 hours);
 *  this renders the hours equivalent beside the input so submitters who
 *  think in hours can sanity-check the figure (open decision 1, settled
 *  2026-07-06: days stay the core unit, with an hours hint). */
export function hoursHint(days: number | undefined): string {
  if (days === undefined || Number.isNaN(days) || days <= 0) return '1 day = 8 hours';
  const hours = Math.round(days * 8 * 10) / 10;
  return `= ${hours} ${hours === 1 ? 'hour' : 'hours'} (1 day = 8 hours)`;
}
