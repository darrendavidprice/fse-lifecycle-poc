import type { Activity, AuditEntry } from '../data/types';
import { ACTIONS, eventDateOf, needsReachConfirmation } from './engine';
import { deliverProfile } from '../data/vocabularies';
import { isTerminal } from '../data/api';

/* ============================================================
   Metrics + queue derivations — pure functions over the record
   set. Deliberately a SIBLING of engine.ts: the engine holds the
   lifecycle RULES; this holds reporting DERIVATIONS (waiting
   times, turnaround, the brief's success-criteria KPIs). Both are
   adapter-agnostic — at Stage 2 heavier aggregate queries can move
   into Postgres views, keeping these signatures.

   Waiting times are reconstructed by scanning the audit trail for
   the ACTIONS labels (with the simulated-email `trigger` as a
   fallback for records that predate the labels). See the note on
   ACTIONS in engine.ts.
   ============================================================ */

const DAY = 86400000;

/* ---------- Thresholds (fixed constants for now) ----------
   These graduate into the dashboard-config surface when it exists
   (backlog §B-dash tail item). */
export const AGEING_EMPHASIS_DAYS = 7;   // waiting chips turn "hot"
export const SENTBACK_EMPHASIS_DAYS = 7; // resubmission tracker emphasis
export const STALLED_DAYS = 30;          // "stalled in stage" on pipeline tiles

/* ---------- Audit scanning helpers ---------- */

function lastWhere(a: Activity, pred: (e: AuditEntry) => boolean): AuditEntry | undefined {
  for (let i = a.audit.length - 1; i >= 0; i--) if (pred(a.audit[i])) return a.audit[i];
  return undefined;
}

function lastEmailAt(a: Activity, triggers: string[]): string | undefined {
  for (let i = a.emails.length - 1; i >= 0; i--) {
    if (triggers.includes(a.emails[i].trigger)) return a.emails[i].at;
  }
  return undefined;
}

/** Whole days between an ISO timestamp and `at` (floor; ≥ 0 clamp not applied). */
export function daysSince(iso: string | undefined, at: Date = new Date()): number | null {
  if (!iso) return null;
  return Math.floor((at.getTime() - new Date(iso).getTime()) / DAY);
}

/* ---------- Queue ageing ---------- */

/** When the activity's CURRENT pending submission was made — the moment
 *  it landed on the FSE desk. Undefined if not pending.
 *  v3: reads the approval recorded on the entry; the ACTIONS label and
 *  email-trigger matches remain only for pre-v3 records that somehow
 *  escaped the store migration. */
export function pendingSince(a: Activity): string | undefined {
  if (a.approval !== 'pending') return undefined;
  return lastWhere(a, e => e.approval === 'pending')?.at
    ?? lastWhere(a, e => e.action === ACTIONS.supportRequested || e.action === ACTIONS.closureSubmitted)?.at
    ?? lastEmailAt(a, ['support_requested', 'closure_submitted'])
    ?? a.updatedAt;
}

/** When the activity was last sent back — the start of the "awaiting
 *  resubmission" wait. Undefined unless approval is changes_requested. */
export function sentBackSince(a: Activity): string | undefined {
  if (a.approval !== 'changes_requested') return undefined;
  return lastWhere(a, e => e.approval === 'changes_requested')?.at
    ?? lastWhere(a, e => e.action === ACTIONS.sentBack)?.at
    ?? lastEmailAt(a, ['changes_requested'])
    ?? a.updatedAt;
}

/** The note attached to the most recent send-back, for the tracker. */
export function sentBackNote(a: Activity): string | undefined {
  return (lastWhere(a, e => e.approval === 'changes_requested')
    ?? lastWhere(a, e => e.action === ACTIONS.sentBack))?.note;
}

/** When the most recent overdue-evaluation reminder was sent, if ever. */
export function lastReminderAt(a: Activity): string | undefined {
  return lastWhere(a, e => e.action === ACTIONS.reminderOverdue)?.at
    ?? lastEmailAt(a, ['reminder_overdue_eval']);
}

/** When the activity entered its current stage (creation if it has
 *  never moved). Drives days-in-stage and the stalled count. */
export function stageEnteredAt(a: Activity): string {
  return lastWhere(a, e => e.toStage === a.stage && e.fromStage !== a.stage)?.at ?? a.createdAt;
}

export function daysInStage(a: Activity, at: Date = new Date()): number {
  return daysSince(stageEnteredAt(a), at) ?? 0;
}

/** Oldest-first comparator for a decision queue (by pendingSince). */
export function byWaitingLongest(x: Activity, y: Activity): number {
  return new Date(pendingSince(x) ?? x.updatedAt).getTime()
    - new Date(pendingSince(y) ?? y.updatedAt).getTime();
}

/* ---------- Success-criteria KPIs (from the brief) ---------- */

export function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Every FSE gate decision paired with the submission it answered, in
 *  days. Walks each audit trail in order: a submission opens a waiting
 *  interval; the next approve/send-back closes it. The best available
 *  proxy for "reduced approval delays". */
export function approvalTurnaroundDays(items: Activity[]): number[] {
  const out: number[] = [];
  const opens = (e: AuditEntry) =>
    e.approval === 'pending'
    || (!e.approval && (e.action === ACTIONS.supportRequested || e.action === ACTIONS.closureSubmitted));
  const closes = (e: AuditEntry) =>
    e.approval === 'approved' || e.approval === 'changes_requested'
    || (!e.approval && (
      e.action === ACTIONS.approvedClosed
      || e.action.startsWith(ACTIONS.approvedSupportPrefix)
      || e.action === ACTIONS.sentBack));
  for (const a of items) {
    let openedAt: string | null = null;
    for (const e of a.audit) {
      if (opens(e)) {
        openedAt = e.at;
      } else if (openedAt && closes(e)) {
        out.push((new Date(e.at).getTime() - new Date(openedAt).getTime()) / DAY);
        openedAt = null;
      }
    }
  }
  return out;
}

/** "% evaluated within the window". Measures SUBMISSION for closure
 *  against the delivered date — FSE's own sign-off delay is measured
 *  separately by turnaround and shouldn't count against submitters.
 *  Denominator: delivered activities that are decidable — either an
 *  evaluation was submitted, or the window has already elapsed with
 *  none. Recently delivered records still inside the window are
 *  excluded (not yet countable either way). Cancelled excluded. */
export function evaluatedWithinWindow(
  items: Activity[], windowDays: number, at: Date = new Date(),
): { within: number; measured: number } {
  let within = 0, measured = 0;
  for (const a of items) {
    if (a.stage === 'cancelled') continue;
    const delivered = eventDateOf(a);
    if (!delivered || new Date(delivered).getTime() > at.getTime()) continue;
    const deliveredMs = new Date(delivered).getTime();
    // A closure submission = the record going pending FROM Report (v3
    // field first; the label match covers unmigrated stragglers).
    const submitted = a.audit.find(
      e => new Date(e.at).getTime() >= deliveredMs && (
        (e.approval === 'pending' && e.fromStage === 'report')
        || e.action === ACTIONS.closureSubmitted),
    );
    if (submitted) {
      measured++;
      if ((new Date(submitted.at).getTime() - deliveredMs) / DAY <= windowDays) within++;
    } else if ((at.getTime() - deliveredMs) / DAY > windowDays) {
      measured++; // window elapsed, nothing submitted — counted as missed
    }
  }
  return { within, measured };
}

/** "% logged before delivery" — created before the event date. Only
 *  records WITH an event date are measurable; the no-date remainder is
 *  reported separately rather than silently inflating the KPI. */
export function loggedPreDelivery(items: Activity[]): { pre: number; measured: number; undated: number } {
  let pre = 0, measured = 0, undated = 0;
  for (const a of items) {
    if (a.stage === 'cancelled') continue;
    const ev = eventDateOf(a);
    if (!ev) { undated++; continue; }
    measured++;
    if (new Date(a.createdAt).getTime() < new Date(ev).getTime()) pre++;
  }
  return { pre, measured, undated };
}

/** The two reach figures (v6). Undefined means not recorded, which is
 *  different from zero. An unconfirmed pre-v6 figure is in neither. */
export function reachOf(a: Activity): { inPerson?: number; online?: number } {
  if (deliverProfile(a.activityType).showAmount) return {};   // money, not people
  return { inPerson: a.deliver?.attendance, online: a.deliver?.onlineReach };
}

export interface ReachTotals {
  inPerson: number; online: number;
  inPersonRecords: number; onlineRecords: number;   // how many records gave a figure
  toConfirm: number;                                // records awaiting the lead
}

/** Totals kept apart: the same person can be in both audiences, so
 *  there is deliberately no combined figure. */
export function sumReach(items: Activity[]): ReachTotals {
  const t: ReachTotals = { inPerson: 0, online: 0, inPersonRecords: 0, onlineRecords: 0, toConfirm: 0 };
  for (const a of items) {
    const r = reachOf(a);
    if (r.inPerson !== undefined) { t.inPerson += r.inPerson; t.inPersonRecords++; }
    if (r.online !== undefined) { t.online += r.online; t.onlineRecords++; }
    if (needsReachConfirmation(a)) t.toConfirm++;
  }
  return t;
}

/** Stalled = live and sitting in its current stage past the threshold. */
export function isStalled(a: Activity, at: Date = new Date()): boolean {
  return !isTerminal(a) && daysInStage(a, at) > STALLED_DAYS;
}

/* ---------- Structured evaluation aggregation (v3, touchstone §6) ----------

   Core questions are common across activities, so their answers add up
   Faculty-wide: scales average, yes/no becomes a percentage, numbers
   sum. Answers are matched by QUESTION ID against each activity's OWN
   plan snapshot, so a later change to the core set never miscounts
   historic responses. Custom questions serve their activity and are
   deliberately not aggregated. */

export interface CoreAggregate {
  questionId: string;
  text: string;
  kind: 'scale' | 'yes_no' | 'number' | 'text';
  answered: number;                 // activities that answered it
  mean?: number;                    // scale
  yesShare?: number;                // yes_no, 0–1
  total?: number;                   // number
}

export function aggregateCoreResponses(items: Activity[]): CoreAggregate[] {
  const byId = new Map<string, CoreAggregate & { values: number[] }>();
  for (const a of items) {
    const ep = a.plan?.evaluationPlan;
    const responses = a.report?.evaluationResponses;
    if (!ep || !responses?.length) continue;
    for (const q of ep.coreQuestions) {
      const r = responses.find(x => x.questionId === q.id);
      if (!r || r.answer === '') continue;
      let agg = byId.get(q.id);
      if (!agg) { agg = { questionId: q.id, text: q.text, kind: q.kind, answered: 0, values: [] }; byId.set(q.id, agg); }
      agg.answered++;
      if (q.kind === 'scale' || q.kind === 'number') {
        const n = Number(r.answer);
        if (!Number.isNaN(n)) agg.values.push(n);
      } else if (q.kind === 'yes_no') {
        agg.values.push(r.answer === 'yes' ? 1 : 0);
      }
    }
  }
  return [...byId.values()].map(({ values, ...agg }) => ({
    ...agg,
    mean: agg.kind === 'scale' && values.length ? values.reduce((s, v) => s + v, 0) / values.length : undefined,
    yesShare: agg.kind === 'yes_no' && values.length ? values.reduce((s, v) => s + v, 0) / values.length : undefined,
    total: agg.kind === 'number' && values.length ? values.reduce((s, v) => s + v, 0) : undefined,
  }));
}
