import type { Activity, Stage, SimulatedEmail } from '../data/types';
import { leadOf } from '../data/types';
import type { TransitionChange } from '../data/api';
import { STAGE_META } from '../data/vocabularies';

/* ============================================================
   Lifecycle engine — the domain rules, kept out of the UI and out
   of the data adapter so both stay dumb. Pure functions only, so
   the same logic runs identically against LocalStorage today and
   Supabase later (some of this becomes a Postgres RPC / Edge fn).

   The two approval gates:
     • leaving Scoping or Plan WHEN support is requested
     • closing from Report & Evaluate
   Everything else auto-progresses.
   ============================================================ */

export const FSE_TEAM_EMAIL = 'fse-engagement@manchester.ac.uk';

/** The next live stage after `s` (undefined if terminal or last). */
export function nextStage(s: Stage): Stage | undefined {
  const chain: Record<Stage, Stage | undefined> = {
    scoping: 'plan',
    plan: 'deliver',
    deliver: 'report',
    report: 'closed',
    closed: undefined,
    cancelled: undefined,
  };
  return chain[s];
}

/** Does moving OUT of the current stage need FSE approval?
 *  Gate 1: scoping/plan + support requested.
 *  Gate 2 (v5): closing from Report needs FSE sign-off ONLY for records
 *  that used FSE support — there the sign-off is fair exchange. Self-
 *  directed records close themselves (verification is a separate, opt-in
 *  status, never a blocker). */
export function needsApprovalToAdvance(a: Activity): boolean {
  if (a.stage === 'report') return a.supportRequested;      // gate 2: supported only
  if ((a.stage === 'scoping' || a.stage === 'plan') && a.supportRequested) return true; // gate 1
  return false;
}

/** Is this a self-directed record (no FSE support requested)? Such
 *  records the submitter fully controls — close when ready, chase never. */
export function isSelfDirected(a: Activity): boolean {
  return !a.supportRequested;
}

/** Verified = confirmed by the FSE team. The currency of the statutory
 *  returns and the CV/promotion exports. A self-reported record
 *  (verified=false) still exists and still counts as activity. */
export function isVerified(a: Activity): boolean {
  return a.verified === true;
}

/** Is this activity currently sitting on an FSE desk, waiting? */
export function isAwaitingFSE(a: Activity): boolean {
  return a.approval === 'pending';
}

/** Which gate/queue is it waiting at (for dashboard grouping)? */
export function gateOf(a: Activity): 'support' | 'closure' | 'verification' | null {
  if (a.approval !== 'pending') return null;
  if (a.stage === 'closed') return 'verification';   // verification of a self-closed record
  if (a.stage === 'report') return 'closure';        // supported closure + verify
  return 'support';
}

/** The activity's effective event date: the ACTUAL delivered date once
 *  recorded, otherwise the planned date (v2 split — the forward-looking
 *  date lives on the activity, actuals live in the Deliver block). */
export function eventDateOf(a: Activity): string | undefined {
  return a.deliver?.eventDate ?? a.plannedDate;
}

/** Has the event date passed? (Deliver auto-completes after the event.) */
export function eventHasPassed(a: Activity, at: Date = new Date()): boolean {
  const d = eventDateOf(a);
  return !!d && new Date(d).getTime() <= at.getTime();
}

/** Days since delivery (for the overdue-evaluation reminder). */
export function daysSinceDelivery(a: Activity, at: Date = new Date()): number | null {
  const d = eventDateOf(a);
  if (!d) return null;
  return Math.floor((at.getTime() - new Date(d).getTime()) / 86400000);
}

/** Evaluation is overdue if delivered > `windowDays` ago and not yet
 *  closed/at-report-with-approval. Window is a configurable default. */
export function evaluationOverdue(a: Activity, windowDays: number, at: Date = new Date()): boolean {
  if (a.stage === 'closed' || a.stage === 'cancelled') return false;
  const since = daysSinceDelivery(a, at);
  return since !== null && since > windowDays && (a.stage === 'deliver' || a.stage === 'report');
}

/** Should the FSE team CHASE this overdue record? Only supported ones
 *  (touchstone §7: chasing someone about their own voluntary, unsupported
 *  activity is surveillance-adjacent). Unsupported overdue records are
 *  MEASURED for the §8 window, never nagged. */
export function chaseEligible(a: Activity, windowDays: number, at: Date = new Date()): boolean {
  return a.supportRequested && evaluationOverdue(a, windowDays, at);
}

/** Compliance confirmations are "required but not blocking" — we surface
 *  a soft warning rather than gating progression on them. */
export function planComplianceComplete(a: Activity): boolean {
  const p = a.plan;
  return !!p && p.healthSafetyConfirmed && p.riskAssessmentConfirmed && p.accessibilityConfirmed;
}

/* ---------- Actions available to each role ---------- */

export type ActivityAction =
  | 'submit_for_support'   // submitter: request FSE support & send to gate
  | 'advance'              // submitter: auto-progress (no approval needed)
  | 'close_self'           // submitter: close own self-directed record (self-reported)
  | 'submit_for_closure'   // submitter (supported): send for FSE sign-off → closes + verifies
  | 'request_verification' // submitter: ask FSE to verify a self-reported record
  | 'cancel'               // submitter/FSE: abandon
  | 'approve'              // FSE: approve at a gate (advance, or close+verify)
  | 'verify'               // FSE: mark a self-reported record verified
  | 'request_changes'      // FSE: send back
  | 'reopen';              // FSE: reopen a closed record (admin)

/** What can the SUBMITTER do with this activity right now? */
export function submitterActions(a: Activity): ActivityAction[] {
  if (a.stage === 'cancelled') return [];
  if (a.stage === 'closed') {
    // A self-reported closed record can still be sent for verification.
    return !a.verified && a.approval !== 'pending' ? ['request_verification'] : [];
  }
  if (a.approval === 'pending') return ['cancel']; // waiting on FSE — nothing but cancel
  const out: ActivityAction[] = [];
  if (a.stage === 'report') {
    if (a.supportRequested) out.push('submit_for_closure');  // supported → gate
    else out.push('close_self');                              // self-directed → own close
  } else if (needsApprovalToAdvance(a)) {
    out.push('submit_for_support');
  } else {
    out.push('advance');
  }
  out.push('cancel');
  return out;
}

/** What can FSE BACK OFFICE do with this activity right now? */
export function fseActions(a: Activity): ActivityAction[] {
  if (a.stage === 'cancelled') return [];
  if (a.stage === 'closed') return a.verified ? ['reopen'] : ['verify', 'reopen'];
  if (a.approval === 'pending') return ['approve', 'request_changes'];
  // In-flight: FSE can administer/cancel.
  return ['cancel'];
}

/* ---------- Email templates (simulated) ---------- */

export function mkEmail(
  to: string, subject: string, body: string, trigger: string,
  channel: 'email' | 'teams' = 'email', at: Date = new Date(),
): SimulatedEmail {
  return { at: at.toISOString(), to, subject, body, trigger, channel };
}

export const emailTemplates = {
  supportRequested: (a: Activity) => mkEmail(
    FSE_TEAM_EMAIL,
    `Support request: ${a.title}`,
    `${leadOf(a).name} has requested FSE Engagement support for "${a.title}" (at ${a.stage}). Review it in the dashboard to approve or send back.`,
    'support_requested',
  ),
  supportApproved: (a: Activity) => mkEmail(
    leadOf(a).email,
    `Approved: ${a.title}`,
    `Your support request for "${a.title}" has been approved. The activity has moved to the next stage.`,
    'support_approved',
  ),
  changesRequested: (a: Activity, note: string) => mkEmail(
    leadOf(a).email,
    `Changes needed: ${a.title}`,
    `The FSE Engagement team has sent "${a.title}" back with a note: "${note}". Update it and resubmit.`,
    'changes_requested',
  ),
  closureSubmitted: (a: Activity) => mkEmail(
    FSE_TEAM_EMAIL,
    `Evaluation ready to close: ${a.title}`,
    `${leadOf(a).name} has submitted the evaluation for "${a.title}". Review and approve to close, or send back for revisions.`,
    'closure_submitted',
  ),
  closed: (a: Activity) => mkEmail(
    leadOf(a).email,
    `Closed: ${a.title}`,
    `"${a.title}" has been signed off and closed. Thank you — it now counts towards Faculty engagement reporting.`,
    'closed',
  ),
  closedSelf: (a: Activity) => mkEmail(
    leadOf(a).email,
    `Recorded: ${a.title}`,
    `"${a.title}" is closed on your record as self-reported. It counts as engagement activity. If you'd like it verified for statutory reporting or your CV, you can request FSE verification any time.`,
    'closed_self',
  ),
  verificationRequested: (a: Activity) => mkEmail(
    FSE_TEAM_EMAIL,
    `Verification requested: ${a.title}`,
    `${leadOf(a).name} has asked the FSE team to verify "${a.title}". Review the record and verify it to make it count towards statutory returns.`,
    'verification_requested',
  ),
  verified: (a: Activity) => mkEmail(
    leadOf(a).email,
    `Verified: ${a.title}`,
    `"${a.title}" has been verified by the FSE Engagement team. It now feeds statutory reporting and carries the verified mark in your CV and promotion exports.`,
    'verified',
  ),
  overdueEvaluation: (a: Activity) => mkEmail(
    leadOf(a).email,
    `Reminder: evaluate ${a.title}`,
    `"${a.title}" was delivered and is waiting for its evaluation. A short write-up now keeps the record complete and reportable.`,
    'reminder_overdue_eval',
  ),
};

/* ---------- Audit action labels (single source) ----------
   Written into every audit entry by the transition builders below, and
   scanned by src/lifecycle/metrics.ts to reconstruct waiting times and
   approval turnaround. Change a label ONLY alongside the metrics that
   match on it. (Candidate improvement at the next schema bump: record
   the approval state on AuditEntry itself so no string-matching is
   needed — noted in DECISIONS_LOG.) */
export const ACTIONS = {
  supportRequested: 'Requested FSE support',
  closureSubmitted: 'Submitted evaluation for closure',
  approvedClosed: 'Approved and closed',
  approvedSupportPrefix: 'Approved support — advanced to ',
  sentBack: 'Sent back for changes',
  reminderOverdue: 'Sent evaluation reminder',
  reopened: 'Reopened closed record',
  cancelled: 'Cancelled activity',
  advancedPrefix: 'Advanced to ',
  closedSelf: 'Closed by submitter (self-reported)',
  verificationRequested: 'Requested FSE verification',
  verified: 'Verified by FSE',
  reachConfirmed: 'Confirmed reach figures',
} as const;

/* ---------- Transition builders ----------
   The ONE implementation of each gate decision and submission, shared
   by the activity detail page and the dashboard's inline/batch actions
   so the two can never drift. Pure: they build a TransitionChange; the
   caller passes it to db.activities.transition(). */

/** Submitter: request FSE support at Gate 1 (approval → pending). */
export function buildSubmitForSupport(a: Activity, by: string): TransitionChange {
  return {
    approval: 'pending', action: ACTIONS.supportRequested, by,
    note: a.supportDetails, emails: [emailTemplates.supportRequested(a)],
  };
}

/** Submitter: submit the evaluation for closure at Gate 2. */
export function buildSubmitForClosure(a: Activity, by: string): TransitionChange {
  return {
    approval: 'pending', action: ACTIONS.closureSubmitted, by,
    emails: [emailTemplates.closureSubmitted(a)],
  };
}

/** Submitter: close a self-directed record yourself. It lands as
 *  self-reported (verified=false) and counts as activity — §4/§7. */
export function buildCloseSelf(a: Activity, by: string): TransitionChange {
  return {
    toStage: 'closed', action: ACTIONS.closedSelf, by,
    patch: { closedAt: new Date().toISOString(), verified: false },
    emails: [emailTemplates.closedSelf(a)],
  };
}

/** Submitter: ask FSE to verify a self-reported record (approval → pending;
 *  the record is already closed). */
export function buildRequestVerification(a: Activity, by: string): TransitionChange {
  return {
    approval: 'pending', action: ACTIONS.verificationRequested, by,
    emails: [emailTemplates.verificationRequested(a)],
  };
}

/** FSE: approve at whichever gate the activity is waiting at.
    Gate 1 advances; Gate 2 (supported closure at report) closes AND
    verifies; a verification request on a closed record just verifies. */
export function buildApprove(a: Activity, by: string, note?: string): TransitionChange {
  if (a.stage === 'report') {
    return {
      toStage: 'closed', approval: 'approved', action: ACTIONS.approvedClosed, by,
      note: note?.trim() || undefined,
      patch: { closedAt: new Date().toISOString(), verified: true, verifiedAt: new Date().toISOString(), verifiedBy: by },
      emails: [emailTemplates.closed(a)],
    };
  }
  if (a.stage === 'closed') {   // approving a verification request
    return {
      approval: 'approved', action: ACTIONS.verified, by,
      patch: { verified: true, verifiedAt: new Date().toISOString(), verifiedBy: by },
      emails: [emailTemplates.verified(a)],
    };
  }
  const ns = nextStage(a.stage)!;
  return {
    toStage: ns, approval: 'approved',
    action: `${ACTIONS.approvedSupportPrefix}${STAGE_META[ns].label}`, by,
    note: note?.trim() || undefined, emails: [emailTemplates.supportApproved(a)],
  };
}

/** FSE: verify a self-reported closed record directly (no pending
 *  request needed). Sets the verified mark and logs it. */
export function buildVerify(a: Activity, by: string): TransitionChange {
  return {
    approval: 'approved', action: ACTIONS.verified, by,
    patch: { verified: true, verifiedAt: new Date().toISOString(), verifiedBy: by },
    emails: [emailTemplates.verified(a)],
  };
}

/** v6: does this record hold an earlier reach figure nobody has split? */
export function needsReachConfirmation(a: Activity): boolean {
  return a.deliver?.legacyReach !== undefined;
}

/** Lead: settle an earlier reach figure. Allowed at any stage, closed
 *  included, and leaves stage, approval and verification alone. A
 *  recorded attendance is never changed here; it can only be supplied
 *  where there was none. The old figure is kept in the audit note. */
export function buildConfirmReach(
  a: Activity, by: string, figures: { inPerson?: number; online?: number },
): TransitionChange {
  if (!needsReachConfirmation(a)) throw new Error('There is no earlier reach figure to confirm.');
  if (leadOf(a).email !== by) throw new Error('Only the lead can confirm the reach figures.');
  const { legacyReach, ...deliver } = a.deliver!;
  const attendance = deliver.attendance ?? figures.inPerson;
  const given = deliver.attendance === undefined ? [figures.inPerson, figures.online] : [figures.online];
  if (given.every(n => n === undefined)) throw new Error('Enter a figure. Use 0 if there was no audience of that kind.');
  if (given.some(n => n !== undefined && (!Number.isInteger(n) || n < 0))) throw new Error('Use whole numbers, 0 or more.');
  const say = (n?: number) => (n === undefined ? 'not recorded' : n.toLocaleString('en-GB'));
  return {
    action: ACTIONS.reachConfirmed, by,
    note: `Earlier reach figure ${say(legacyReach)}. Now in person: ${say(attendance)}; online: ${say(figures.online)}.`,
    patch: { deliver: {
      ...deliver,
      ...(attendance !== undefined ? { attendance } : {}),
      ...(figures.online !== undefined ? { onlineReach: figures.online } : {}),
    } },
  };
}

/** FSE: send back with a note. The note is REQUIRED — enforced here so
    every caller (detail page, inline row, batch bar) gets the rule. */
export function buildSendBack(a: Activity, by: string, note: string): TransitionChange {
  if (!note.trim()) throw new Error('A note is required when sending back for changes.');
  return {
    approval: 'changes_requested', action: ACTIONS.sentBack, by,
    note: note.trim(), emails: [emailTemplates.changesRequested(a, note.trim())],
  };
}

/** FSE: nudge an overdue evaluation. No stage/approval change — logs the
    reminder on the audit trail and the simulated email to the LEAD. */
export function buildRemindOverdue(a: Activity, by: string): TransitionChange {
  return { action: ACTIONS.reminderOverdue, by, emails: [emailTemplates.overdueEvaluation(a)] };
}
