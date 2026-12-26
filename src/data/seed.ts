import type {
  Resource,
  Activity, ApprovalState, AuditEntry, Person, Contributor,
  PartnerOrganisation, StrategicPriority, CompetencyFramework, EvidenceClaim,
  EvaluationCoreSet, EvaluationPlan, CollaborationRequest,
} from './types';
import { approvalForAuditAction } from './types';
import { STRATEGIC_THEMES } from './vocabularies';

/* ============================================================
   Seed content — illustrative FSE engagement activities.
   Deliberately spread across every lifecycle stage and both
   terminal states (closed + cancelled), with varied departments,
   audiences, activity types and support-requested cases, so the
   Submitter views AND the FSE dashboard have something real to
   show on first load. All fictional. Swap this module for a real
   data source with no UI changes.
   ============================================================ */

const now = new Date();
const day = 86400000;
const iso = (offsetDays: number, h = 10, m = 0) => {
  const d = new Date(now.getTime() + offsetDays * day);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

// A few recurring people so "my activities" and ownership feel real.
const people: Record<string, Person> = {
  price:   { name: 'Darren Price', email: 'darren.price@manchester.ac.uk', department: 'physics_astronomy' },
  rivera:  { name: 'Alex Rivera', email: 'alex.rivera@example.ac.uk', department: 'chemistry' },
  okoro:   { name: 'Sam Okoro', email: 'sam.okoro@example.ac.uk', department: 'computer_science' },
  lee: { name: 'Jordan Lee', email: 'jordan.lee@example.ac.uk', department: 'mace' },
  patel:  { name: 'Robin Patel', email: 'robin.patel@example.ac.uk', department: 'earth_env' },
  team:    { name: 'FSE Engagement', email: 'fse-engagement@manchester.ac.uk', department: 'fse_faculty' },
};

const ADMIN = 'fse-engagement@manchester.ac.uk';

/** Build an activity, filling repetitive provenance so records stay
 *  readable. `owner` becomes the `led` contributor; `also` adds further
 *  contributors. plannedDate is derived from the delivered date or the
 *  scoping provisional date unless given explicitly. */
function mk(
  base: Pick<Activity, 'id' | 'title' | 'stage' | 'department' | 'activityType' | 'audiences' | 'themes'> &
    Partial<Activity> & { owner: Person; also?: Contributor[]; createdOffset: number },
): Activity {
  const { createdOffset, owner, also, ...rest } = base;
  const approval: ApprovalState = base.approval ?? 'not_required';
  const created = iso(createdOffset, 9);
  // v3: gate-relevant seed entries carry the approval state they set,
  // exactly as transition() writes it for real records.
  const audit: AuditEntry[] = (base.audit ?? [
    { at: created, by: owner.email, action: 'Created activity', toStage: base.stage },
  ]).map(e => {
    const ap = e.approval ?? approvalForAuditAction(e.action);
    return ap ? { ...e, approval: ap } : e;
  });
  return {
    supportRequested: false,
    priorityAudience: false,
    approval,
    emails: [],
    createdAt: created,
    updatedAt: created,
    audit,
    contributors: [{ person: owner, role: 'led' }, ...(also ?? [])],
    partnerIds: base.partnerIds ?? [],
    plannedDate: base.plannedDate ?? base.deliver?.eventDate ?? base.scoping?.provisionalDate,
    ...rest,
  } as Activity;
}

/* ---------- Evaluation core set (v3 — DRAFT pending R-eval-core) ----------

   The Faculty's common questions, held as versioned data. This seed is
   a DRAFT standing in until the real Faculty core question set is
   supplied (RESOURCE_PLAN R-eval-core); plans snapshot the questions
   they were made against, so replacing this later never rewrites an
   instrument someone already planned. */

const CORE_QUESTIONS = [
  { id: 'core-satisfaction', kind: 'scale' as const,
    text: 'Overall, participants responded positively to this activity.',
    hint: '1 = strongly disagree, 5 = strongly agree — from feedback, not hope' },
  { id: 'core-audience-reached', kind: 'yes_no' as const,
    text: 'Did the activity reach the audience you intended?' },
  { id: 'core-learning', kind: 'yes_no' as const,
    text: 'Did participants report learning or taking away something new?' },
  { id: 'core-feedback-count', kind: 'number' as const,
    text: 'How many people gave feedback (any form)?' },
  { id: 'core-change', kind: 'text' as const,
    text: 'What would you do differently next time?' },
];

export const SEED_EVAL_CORES: EvaluationCoreSet[] = [{
  id: 'evalcore-fse',
  name: 'FSE core evaluation questions',
  version: '0.1-draft',
  status: 'draft',
  questions: CORE_QUESTIONS,
  createdAt: iso(-180, 9), updatedAt: iso(-180, 9),
}];

/** An instrument as authored at Plan: the core snapshot + customs. */
const evalPlan = (custom: EvaluationPlan['customQuestions'], notes?: string): EvaluationPlan => ({
  coreSetId: 'evalcore-fse', coreSetVersion: '0.1-draft',
  coreQuestions: CORE_QUESTIONS, customQuestions: custom, notes,
});

export const SEED_ACTIVITIES: Activity[] = [
  /* ---------------- SCOPING ---------------- */
  mk({
    // Non-event output (v0.4.0 taxonomy): a public-engagement grant
    // application logged at Scoping — the record is broader than
    // attended events, and this triggers the grant-costing guidance.
    id: 'act-lightwaves-bid', title: 'Grant bid: light and sound installation for Lightwaves',
    stage: 'scoping', department: 'eee', activityType: 'grant_application',
    audiences: ['general_public', 'families'], themes: ['civic_manchester'],
    owner: people.rivera, createdOffset: -4,
    scoping: {
      aim: 'Bid to the festival commission fund for an interactive electromagnetic-spectrum installation, co-designed with a local artist.',
      fundingLink: 'Lightwaves open call (deadline September)',
      partners: 'Quays Culture (tbc)', expectedAudience: 'Festival footfall; families after dark',
    },
  }),
  mk({
    id: 'act-darkmatter-schools', title: 'Dark matter roadshow for sixth forms', stage: 'scoping',
    department: 'physics_astronomy', activityType: 'schools_outreach',
    audiences: ['post16', 'teachers'], themes: ['widening_participation', 'research_impact'],
    owner: people.price, createdOffset: -6, priorityAudience: true, heatEligible: true,
    partnerIds: ['prt-jodrell', 'prt-loreto'],
    scoping: {
      aim: 'A touring talk + hands-on session bringing dark matter detection to Greater Manchester sixth forms, targeting schools with low progression to physics.',
      fundingLink: 'STFC Public Engagement Fund (intending to bid)',
      partners: 'Jodrell Bank, two partner colleges',
      provisionalDate: iso(120), expectedAudience: 'Year 12–13 physics students in widening-participation schools',
    },
  }),
  mk({
    id: 'act-climate-cafe', title: 'Climate café pop-up in Wythenshawe', stage: 'scoping',
    department: 'earth_env', activityType: 'community_partnership',
    audiences: ['community_groups', 'general_public'], themes: ['net_zero', 'civic_manchester'],
    owner: people.patel, createdOffset: -3, supportRequested: true, approval: 'pending',
    partnerIds: ['prt-wythenshawe-cc'],
    supportDetails: 'Need help with community venue links and a small materials budget (~£400).',
    scoping: {
      aim: 'A relaxed drop-in where residents discuss local climate concerns with researchers over coffee.',
      partners: 'Wythenshawe community centre (initial contact made)',
      provisionalDate: iso(70), expectedAudience: 'Local residents, community groups',
    },
    audit: [
      { at: iso(-3, 9), by: people.patel.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-1, 14), by: people.patel.email, action: 'Requested FSE support', toStage: 'scoping', note: 'Venue links + small budget' },
    ],
    emails: [
      { at: iso(-1, 14), to: ADMIN, subject: 'Support request: Climate café pop-up in Wythenshawe', body: 'Robin Patel has requested FSE Engagement support (at scoping).', trigger: 'support_requested', channel: 'email' },
    ],
  }),

  /* ---------------- PLAN ---------------- */
  mk({
    id: 'act-robotics-taster', title: 'Robotics taster afternoon', stage: 'plan',
    department: 'computer_science', activityType: 'workshop',
    audiences: ['secondary'], themes: ['widening_participation', 'digital_futures'],
    owner: people.okoro, createdOffset: -20,
    scoping: { aim: 'Drop-in robotics session; drive a robot, tweak the code.', expectedAudience: 'KS3–4' },
    plan: {
      objectives: 'Spark interest in computing among KS3–4 pupils; give a low-stakes first coding experience.',
      intendedOutcomes: 'At least 60 pupils reached; measurable uplift in "computing is for me" survey item.',
      deliveryFormat: 'In person, Kilburn Building, drop-in over 3 hours',
      evaluationApproach: 'Short pre/post cards + facilitator observation',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: false,
    },
  }),
  mk({
    id: 'act-chem-magic', title: 'Chemistry magic show at the Science Festival', stage: 'plan',
    department: 'chemistry', activityType: 'festival',
    audiences: ['families', 'primary'], themes: ['social_responsibility'],
    owner: people.rivera, createdOffset: -25, supportRequested: true, approval: 'pending',
    partnerIds: ['prt-msf'], chargeable: false,
    supportDetails: 'Requesting technician time, consumables budget (~£1,200) and a risk-assessment review for pyrotechnic demos.',
    scoping: { aim: 'High-energy chemistry demo show for families.', expectedAudience: 'Families with primary-age children' },
    plan: {
      objectives: 'Deliver a safe, spectacular demo show that gets families excited about chemistry.',
      intendedOutcomes: '3 shows, ~150 per show; strong satisfaction; 20+ new mailing-list sign-ups.',
      deliveryFormat: 'In person, University Place, 3 timed shows',
      evaluationPlan: evalPlan(
        [{ id: 'q-signups', kind: 'number', text: 'How many new mailing-list sign-ups did the shows generate?' }],
        'Exit survey + headcount + social reach',
      ),
      resourceRequest: 'Technician (2 days), consumables ~£1,200, RA review for pyrotechnics.',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: false, accessibilityConfirmed: true,
    },
    audit: [
      { at: iso(-25, 9), by: people.rivera.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-18, 11), by: people.rivera.email, action: 'Advanced to Plan', fromStage: 'scoping', toStage: 'plan' },
      { at: iso(-4, 16), by: people.rivera.email, action: 'Requested FSE support', toStage: 'plan', note: 'Technician + consumables + RA review' },
    ],
    emails: [
      { at: iso(-4, 16), to: ADMIN, subject: 'Support request: Chemistry magic show at the Science Festival', body: 'Alex Rivera has requested FSE Engagement support (at plan).', trigger: 'support_requested', channel: 'email' },
    ],
  }),
  mk({
    // Sent back at Gate 1 and never resubmitted — feeds the FSE
    // "awaiting resubmission" tracker (v0.3.0).
    id: 'act-rock-lab', title: 'Pop-up rock and fossil lab at Central Library', stage: 'plan',
    department: 'earth_env', activityType: 'workshop',
    audiences: ['families', 'general_public'], themes: ['civic_manchester', 'social_responsibility'],
    owner: people.patel, createdOffset: -30, supportRequested: true, approval: 'changes_requested',
    supportDetails: 'Transport for specimen cases and a small budget for handling gloves and signage.',
    scoping: { aim: 'Hands-on geology drop-in in the city centre.', expectedAudience: 'Families, passing public' },
    plan: {
      objectives: 'Bring the department’s teaching specimens to a civic venue for a hands-on drop-in.',
      intendedOutcomes: '~250 visitors across the day; library partnership established.',
      deliveryFormat: 'In person, Manchester Central Library, drop-in',
      evaluationApproach: 'Headcount + visitor comment cards',
      resourceRequest: 'Specimen transport + ~£150 consumables.',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: false, accessibilityConfirmed: true,
    },
    audit: [
      { at: iso(-30, 9), by: people.patel.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-21, 10), by: people.patel.email, action: 'Advanced to Plan', fromStage: 'scoping', toStage: 'plan' },
      { at: iso(-12, 14), by: people.patel.email, action: 'Requested FSE support', toStage: 'plan', note: 'Transport + consumables' },
      { at: iso(-9, 11), by: ADMIN, action: 'Sent back for changes', toStage: 'plan', note: 'Please confirm the risk assessment and a provisional date with the library before we commit transport.' },
    ],
    emails: [
      { at: iso(-12, 14), to: ADMIN, subject: 'Support request: Pop-up rock and fossil lab at Central Library', body: 'Robin Patel has requested FSE Engagement support (at plan).', trigger: 'support_requested', channel: 'email' },
      { at: iso(-9, 11), to: people.patel.email, subject: 'Changes needed: Pop-up rock and fossil lab at Central Library', body: 'The FSE Engagement team has sent this back with a note: "Please confirm the risk assessment and a provisional date with the library before we commit transport."', trigger: 'changes_requested', channel: 'email' },
    ],
  }),
  mk({
    id: 'act-bridge-build', title: 'Big bridge build — engineering challenge day', stage: 'plan',
    department: 'mace', activityType: 'schools_outreach',
    audiences: ['secondary', 'teachers'], themes: ['widening_participation'],
    owner: people.lee, createdOffset: -14, heatEligible: true,
    scoping: { aim: 'Schools compete to build the strongest model bridge.', expectedAudience: 'KS3' },
    plan: {
      objectives: 'Team engineering challenge introducing structural concepts.',
      intendedOutcomes: '8 schools, ~200 pupils; teacher follow-up pack distributed.',
      deliveryFormat: 'In person, on campus, full day',
      evaluationApproach: 'Teacher feedback form + pupil vote',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
  }),

  /* ---------------- DELIVER ---------------- */
  mk({
    id: 'act-pi-day', title: 'Pi Day maths trail around campus', stage: 'deliver',
    department: 'maths', activityType: 'public_event',
    audiences: ['families', 'general_public'], themes: ['social_responsibility'],
    owner: people.okoro, createdOffset: -40,
    scoping: { aim: 'A self-guided maths trail for Pi Day.', expectedAudience: 'Families, public' },
    plan: {
      objectives: 'Playful public maths for Pi Day.', intendedOutcomes: '~300 participants over the day.',
      deliveryFormat: 'Self-guided trail, campus', evaluationApproach: 'Completion cards + count',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    chargeable: false,
    deliver: { eventDate: iso(-2, 11), venue: 'University campus (outdoor trail)', attendance: 280, attendanceBasis: 'estimated', staffTimeDays: 4, adjustments: 'Added an extra clue station near the library after queueing.', observations: 'Strong family turnout; ran out of trail cards by mid-afternoon.' },
    audit: [
      { at: iso(-40, 9), by: people.okoro.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-30, 10), by: people.okoro.email, action: 'Advanced to Plan', fromStage: 'scoping', toStage: 'plan' },
      { at: iso(-12, 10), by: people.okoro.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
    ],
  }),
  mk({
    id: 'act-materials-expo', title: 'Materials of the future — shopping centre exhibition', stage: 'deliver',
    department: 'materials', activityType: 'exhibition',
    audiences: ['general_public', 'families'], themes: ['research_impact', 'net_zero'],
    owner: people.lee, createdOffset: -35, priorityAudience: true,
    partnerIds: ['prt-arndale'], chargeable: false,
    plan: {
      objectives: 'Bring materials research to a non-university audience in the Trafford Centre.',
      intendedOutcomes: '~1,000 interactions across a weekend.',
      deliveryFormat: 'Staffed stand, 2 days', evaluationApproach: 'Tally + short intercept surveys',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    // Attendance logged, online reach not recorded (blank, not zero).
    deliver: { eventDate: iso(-20, 10), venue: 'Manchester Arndale', attendance: 1150, attendanceBasis: 'estimated', staffTimeDays: 9, observations: 'Great footfall; the self-healing polymer demo drew the biggest crowds.' },
    audit: [
      { at: iso(-35, 9), by: people.lee.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-22, 10), by: people.lee.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
    ],
  }),

  /* ---------------- REPORT & EVALUATE ---------------- */
  mk({
    id: 'act-space-lecture', title: 'Public lecture: “Life beyond Earth?”', stage: 'report',
    department: 'physics_astronomy', activityType: 'public_lecture',
    audiences: ['general_public'], themes: ['research_impact'],
    owner: people.price, createdOffset: -60,
    plan: {
      objectives: 'Flagship public lecture on astrobiology.', intendedOutcomes: '400-seat theatre, near capacity.',
      deliveryFormat: 'In person + livestream',
      evaluationPlan: evalPlan(
        [{ id: 'q-stream-views', kind: 'number', text: 'Livestream views within one week' }],
        'Post-event survey + stream analytics',
      ),
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    chargeable: false,
    deliver: { eventDate: iso(-18, 18), venue: 'University Place, Theatre A', attendance: 380, attendanceBasis: 'actual', staffTimeDays: 2, onlineReach: 860, observations: 'Full house; lively Q&A ran 30 minutes over.' },
    report: {
      evaluationResponses: [
        { questionId: 'core-satisfaction', answer: '5' },
        { questionId: 'core-audience-reached', answer: 'yes' },
        { questionId: 'core-learning', answer: 'yes' },
        { questionId: 'core-feedback-count', answer: '512' },
        { questionId: 'core-change', answer: 'Start the Q&A earlier and staff the livestream chat properly.' },
        { questionId: 'q-stream-views', answer: '860' },
      ],
      quantMetrics: '380 in person, 860 livestream views, 512 survey responses.',
      qualFeedback: '“Made a hard topic feel reachable.” Recurring theme: wanted more on the detection methods.',
      learningPoints: 'Start the Q&A earlier; the livestream chat needed a second moderator.',
      followUps: 'Repeat as an annual fixture; share the recording with partner schools.',
      impactEvidence: 'Survey dataset + 3 usable testimonial quotes for a case study.',
    },
    audit: [
      { at: iso(-60, 9), by: people.price.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-19, 10), by: people.price.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-10, 10), by: people.price.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
    ],
  }),
  mk({
    id: 'act-code-club', title: 'Girls who code — after-school club series', stage: 'report',
    department: 'computer_science', activityType: 'schools_outreach',
    audiences: ['secondary', 'hard_to_reach'], themes: ['widening_participation', 'digital_futures'],
    owner: people.okoro, also: [{ person: people.rivera, role: 'co_delivered' }],
    createdOffset: -90, priorityAudience: true, supportRequested: true, approval: 'pending',
    partnerIds: ['prt-loreto'], chargeable: false, heatEligible: true,
    hebci: { eligible: false, exclusionReason: 'Primary purpose is widening participation — excluded from Table 5.' },
    supportDetails: 'FSE funded travel + volunteer coordination for the series.',
    plan: {
      objectives: 'A 6-week coding club for girls in two WP schools.', intendedOutcomes: 'Sustained attendance; confidence uplift.',
      deliveryFormat: 'Weekly, in schools',
      evaluationPlan: evalPlan(
        [{ id: 'q-confidence', kind: 'number', text: 'Mean confidence uplift on the validated 5-point scale' }],
        'Attendance + validated confidence scale',
      ),
      resourceRequest: 'Travel + volunteer coordination', healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    deliver: { eventDate: iso(-14, 16), venue: 'Two partner schools', attendance: 34, attendanceBasis: 'actual', staffTimeDays: 6, observations: 'Retention strong across all 6 weeks in both schools.', heat: { consentFormsCollected: true, uploadedToHeat: false } },
    report: {
      evaluationResponses: [
        { questionId: 'core-satisfaction', answer: '4' },
        { questionId: 'core-audience-reached', answer: 'yes' },
        { questionId: 'core-learning', answer: 'yes' },
        { questionId: 'core-feedback-count', answer: '34' },
        { questionId: 'core-change', answer: 'Recruit one more volunteer per site; six weeks is right.' },
        { questionId: 'q-confidence', answer: '1.4' },
      ],
      quantMetrics: '34 pupils, 88% average attendance, +1.4 mean confidence uplift (5-point scale).',
      qualFeedback: '“I didn’t think coding was for someone like me.” Teachers asked to run it again.',
      learningPoints: 'Six weeks is the right length; recruit one more volunteer per site.',
      followUps: 'Bid to extend to four schools next year.',
      impactEvidence: 'Pre/post confidence dataset; teacher letters of support.',
    },
    audit: [
      { at: iso(-90, 9), by: people.okoro.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-15, 10), by: people.okoro.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-6, 10), by: people.okoro.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
      { at: iso(-2, 15), by: people.okoro.email, action: 'Submitted evaluation for closure', toStage: 'report', note: 'Ready for sign-off' },
    ],
    emails: [
      { at: iso(-2, 15), to: ADMIN, subject: 'Evaluation ready to close: Girls who code — after-school club series', body: 'Sam Okoro has submitted the evaluation for sign-off.', trigger: 'closure_submitted', channel: 'email' },
    ],
  }),
  mk({
    id: 'act-river-survey', title: 'Citizen science river survey', stage: 'report',
    department: 'earth_env', activityType: 'citizen_science',
    audiences: ['community_groups', 'general_public'], themes: ['net_zero', 'civic_manchester'],
    owner: people.patel, also: [{ person: people.price, role: 'supported' }],
    createdOffset: -75, partnerIds: ['prt-mersey'], chargeable: false,
    plan: {
      objectives: 'Volunteers sample water quality along the Mersey.', intendedOutcomes: 'Usable dataset + engaged volunteers.',
      deliveryFormat: 'Field sessions over a month', evaluationApproach: 'Data completeness + volunteer survey',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    deliver: { eventDate: iso(-25, 10), venue: 'River Mersey, Chorlton Water Park', attendance: 46, attendanceBasis: 'actual', staffTimeDays: 5, observations: 'Volunteers returned week on week; data quality high.' },
    report: {
      quantMetrics: '46 volunteers, 210 samples, 12 sites.',
      qualFeedback: 'Strong sense of local ownership; several asked to continue.',
      learningPoints: 'Provide a simpler data-entry form next time.',
      followUps: 'Feed results to the catchment partnership.',
    },
    audit: [
      { at: iso(-75, 9), by: people.patel.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-27, 10), by: people.patel.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-20, 10), by: people.patel.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
    ],
  }),

  /* ---------------- CLOSED ---------------- */
  mk({
    id: 'act-particle-lates', title: 'Particle physics at Manchester Museum Lates', stage: 'closed',
    department: 'physics_astronomy', activityType: 'public_event',
    audiences: ['general_public'], themes: ['research_impact', 'civic_manchester'],
    owner: people.price, createdOffset: -140, closedAt: iso(-40),
    partnerIds: ['prt-mcr-museum'], chargeable: true,
    plan: {
      objectives: 'Adults-only evening of particle physics stalls.', intendedOutcomes: '~250 visitors.',
      deliveryFormat: 'Museum Lates, evening',
      evaluationPlan: evalPlan([], 'Count + intercept survey'),
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    deliver: { eventDate: iso(-55, 19), venue: 'Manchester Museum', attendance: 260, attendanceBasis: 'actual', staffTimeDays: 3, observations: 'Cloud chamber was the star of the night.' },
    report: {
      evaluationResponses: [
        { questionId: 'core-satisfaction', answer: '5' },
        { questionId: 'core-audience-reached', answer: 'yes' },
        { questionId: 'core-learning', answer: 'yes' },
        { questionId: 'core-feedback-count', answer: '118' },
        { questionId: 'core-change', answer: 'Two cloud chambers next time to cut the queue.' },
      ],
      quantMetrics: '260 visitors, 94% would recommend.',
      qualFeedback: 'Adults appreciated the informal, no-jargon format.',
      learningPoints: 'Two cloud chambers next time to cut the queue.',
      followUps: 'Booked in for next year’s Lates programme.',
      impactEvidence: 'Survey + photos cleared for use.',
    },
    audit: [
      { at: iso(-140, 9), by: people.price.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-56, 10), by: people.price.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-48, 10), by: people.price.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
      { at: iso(-42, 11), by: people.price.email, action: 'Submitted evaluation for closure', toStage: 'report' },
      { at: iso(-40, 9), by: ADMIN, action: 'Approved and closed', fromStage: 'report', toStage: 'closed', note: 'Excellent write-up.' },
    ],
    emails: [
      { at: iso(-40, 9), to: people.price.email, subject: 'Closed: Particle physics at Manchester Museum Lates', body: 'Signed off and closed. Thank you.', trigger: 'closed', channel: 'email' },
    ],
  }),
  mk({
    id: 'act-net-zero-panel', title: 'Net zero community panel', stage: 'closed',
    department: 'earth_env', activityType: 'policy_engagement',
    audiences: ['policymakers', 'community_groups'], themes: ['net_zero', 'civic_manchester'],
    owner: people.patel, createdOffset: -120, closedAt: iso(-30),
    partnerIds: ['prt-wythenshawe-cc'], chargeable: false,
    plan: {
      objectives: 'Public panel linking researchers, council and residents.', intendedOutcomes: 'Shared priorities document.',
      deliveryFormat: 'Evening panel + workshop', evaluationApproach: 'Survey + follow-up interviews',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    deliver: { eventDate: iso(-45, 18), venue: 'Wythenshawe Forum', attendance: 90, attendanceBasis: 'actual', staffTimeDays: 2 },
    report: {
      quantMetrics: '90 attendees; 1 priorities document produced.',
      qualFeedback: 'Councillors valued direct resident input.',
      learningPoints: 'Allow more workshop time, less panel time.',
      followUps: 'Priorities fed into the council’s consultation.',
      impactEvidence: 'Priorities document adopted as consultation input.',
    },
    audit: [
      { at: iso(-120, 9), by: people.patel.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-46, 10), by: people.patel.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-38, 10), by: people.patel.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
      { at: iso(-30, 9), by: ADMIN, action: 'Approved and closed', fromStage: 'report', toStage: 'closed' },
    ],
  }),
  mk({
    id: 'act-eng-week', title: 'Tomorrow’s Engineers Week assembly tour', stage: 'closed',
    department: 'mace', activityType: 'schools_outreach',
    audiences: ['secondary', 'teachers'], themes: ['widening_participation'],
    owner: people.lee, createdOffset: -110, closedAt: iso(-52), heatEligible: true,
    plan: {
      objectives: 'Assemblies across five schools for Engineers Week.', intendedOutcomes: '~1,500 pupils.',
      deliveryFormat: 'School assemblies', evaluationApproach: 'Teacher forms + pupil poll',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    deliver: { eventDate: iso(-70, 10), venue: 'Twelve schools across Greater Manchester', attendance: 1480, attendanceBasis: 'actual', staffTimeDays: 10, heat: { consentFormsCollected: true, uploadedToHeat: true, uploadDate: iso(-60).slice(0, 10) } },
    report: {
      quantMetrics: '1,480 pupils across 5 schools.',
      qualFeedback: 'Teachers rated relevance highly.',
      learningPoints: 'Tighten the assembly to 25 minutes.',
      followUps: 'Two schools booked follow-up workshops.',
    },
    audit: [
      { at: iso(-110, 9), by: people.lee.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-71, 10), by: people.lee.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
      { at: iso(-60, 10), by: people.lee.email, action: 'Advanced to Report & evaluate', fromStage: 'deliver', toStage: 'report' },
      { at: iso(-52, 9), by: ADMIN, action: 'Approved and closed', fromStage: 'report', toStage: 'closed' },
    ],
  }),

  /* ---------------- CANCELLED ---------------- */
  mk({
    id: 'act-drone-demo', title: 'Drone flying demo on the quad', stage: 'cancelled',
    department: 'eee', activityType: 'public_event',
    audiences: ['families', 'general_public'], themes: ['digital_futures'],
    owner: people.lee, createdOffset: -50,
    cancelReason: 'CAA permissions for the site couldn’t be secured in time; parking it for a future indoor version.',
    scoping: { aim: 'Live drone demo showing autonomous flight.', expectedAudience: 'Families, public' },
    plan: {
      objectives: 'Show off autonomous drones to a public audience.', intendedOutcomes: '~200 spectators.',
      deliveryFormat: 'Outdoor demo', evaluationApproach: 'Count + survey',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: false, accessibilityConfirmed: false,
    },
    audit: [
      { at: iso(-50, 9), by: people.lee.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-44, 10), by: people.lee.email, action: 'Advanced to Plan', fromStage: 'scoping', toStage: 'plan' },
      { at: iso(-33, 15), by: people.lee.email, action: 'Cancelled activity', fromStage: 'plan', toStage: 'cancelled', note: 'CAA permissions not secured in time.' },
    ],
  }),
  mk({
    id: 'act-podcast', title: 'FSE research podcast pilot', stage: 'cancelled',
    department: 'fse_faculty', activityType: 'media',
    audiences: ['general_public'], themes: ['research_impact', 'digital_futures'],
    owner: people.team, createdOffset: -28,
    cancelReason: 'Overlaps with a central University podcast now in production; consolidating effort there.',
    scoping: { aim: 'A short-run podcast profiling FSE researchers.', expectedAudience: 'Public, prospective students' },
    audit: [
      { at: iso(-28, 9), by: people.team.email, action: 'Created activity', toStage: 'scoping' },
      { at: iso(-9, 12), by: ADMIN, action: 'Cancelled activity', fromStage: 'scoping', toStage: 'cancelled', note: 'Consolidating with the central podcast.' },
    ],
  }),

  /* --- one overdue-evaluation case (delivered long ago, still at deliver) --- */
  mk({
    id: 'act-brew-astro', title: 'Astronomy on tap — brewery night', stage: 'deliver',
    department: 'physics_astronomy', activityType: 'public_event',
    audiences: ['general_public'], themes: ['research_impact', 'civic_manchester'],
    owner: people.price, createdOffset: -45,
    plan: {
      objectives: 'Informal astronomy talks in a brewery taproom.', intendedOutcomes: '~80 attendees.',
      deliveryFormat: 'Taproom, evening', evaluationApproach: 'Headcount + quick survey',
      healthSafetyConfirmed: true, riskAssessmentConfirmed: true, accessibilityConfirmed: true,
    },
    chargeable: true,
    deliver: { eventDate: iso(-24, 19), venue: 'Runaway Brewery, Green Quarter', attendance: 95, attendanceBasis: 'actual', staffTimeDays: 1, observations: 'Packed out; ran a second Q&A.' },
    audit: [
      { at: iso(-45, 9), by: people.price.email, action: 'Created activity', toStage: 'plan' },
      { at: iso(-26, 10), by: people.price.email, action: 'Advanced to Deliver', fromStage: 'plan', toStage: 'deliver' },
    ],
    emails: [
      { at: iso(-9, 9), to: people.price.email, subject: 'Reminder: evaluate Astronomy on tap — brewery night', body: 'This activity was delivered and is waiting for its evaluation.', trigger: 'reminder_overdue_eval', channel: 'email' },
    ],
  }),
];

/* v5: historically-closed seed records were signed off under the old
 *  Gate 2, so they are VERIFIED. One is deliberately left self-reported
 *  to demonstrate the new state on the dashboard and achievements. */
for (const a of SEED_ACTIVITIES) {
  if (a.stage === 'closed' && a.verified === undefined) {
    a.verified = true;
    a.verifiedAt = a.closedAt;
    a.verifiedBy = ADMIN;
  }
}
// Leave one closed record self-reported to show the new state.
{
  const selfClosed = SEED_ACTIVITIES.find(a => a.id === 'act-net-zero-panel');
  if (selfClosed) { selfClosed.verified = false; selfClosed.verifiedAt = undefined; selfClosed.verifiedBy = undefined; }
}
/* ============================================================
   Reference-collection seeds (v2 schema round).
   ============================================================ */

/** Everyone the prototype knows about — the stand-in for the M365
 *  directory. Used by the contributor pickers; replaced by an Entra
 *  people search at Stage 2. */
export const SEED_PEOPLE: Person[] = Object.values(people);

const ts = iso(-180, 9);
const stamp = { createdAt: ts, updatedAt: ts };

/** Partner organisations — the CRM core. Extracted from the free-text
 *  partner mentions in the activity seeds; free text remains on scoping
 *  for unmatched names. All fictional relationships. */
export const SEED_PARTNERS: PartnerOrganisation[] = [
  { id: 'prt-jodrell', name: 'Jodrell Bank Discovery Centre', sector: 'cultural',
    contacts: [{ name: 'Engagement office', email: 'engage@jodrellbank.example' }],
    notes: 'Long-standing physics outreach partner.', ...stamp },
  { id: 'prt-mcr-museum', name: 'Manchester Museum', sector: 'cultural',
    contacts: [{ name: 'Public programmes team' }],
    notes: 'Hosts the Lates series; strong repeat relationship.', ...stamp },
  { id: 'prt-msf', name: 'Manchester Science Festival', sector: 'cultural',
    notes: 'Annual festival slot each October.', ...stamp },
  { id: 'prt-wythenshawe-cc', name: 'Wythenshawe Community Centre', sector: 'community',
    contacts: [{ name: 'Centre manager' }],
    notes: 'New relationship via the climate café scoping.', ...stamp },
  { id: 'prt-loreto', name: 'Loreto Sixth Form College', sector: 'college',
    notes: 'WP partner college; hosts schools programmes.', ...stamp },
  { id: 'prt-arndale', name: 'Manchester Arndale', sector: 'industry',
    notes: 'Venue partner for high-footfall exhibitions.', ...stamp },
  { id: 'prt-mersey', name: 'Mersey Rivers Trust', sector: 'charity',
    notes: 'Citizen-science data feeds their catchment partnership.', ...stamp },
];

/** Strategic priorities — configurable data (weights feed the volume
 *  axis; targets feed targets-vs-actuals). Seeded from the old themes
 *  vocabulary so existing activity references stay valid. Weights and
 *  targets are illustrative pending Faculty strategic goals. */
export const SEED_PRIORITIES: StrategicPriority[] = STRATEGIC_THEMES.map(t => ({
  id: t.id,
  label: t.label,
  weight: t.id === 'widening_participation' ? 1.5 : t.id === 'civic_manchester' ? 1.25 : 1,
  target: t.id === 'widening_participation' ? 40 : undefined,
  ...stamp,
}));

/** Placeholder competency framework — the pluggable shape the real
 *  Faculty/national framework (supplied later as JSON/CSV) drops into.
 *  Deliberately small: four dimensions × three levels, one criterion
 *  each. promotionCriteriaRef shows where the promotion-case mapping
 *  attaches. */
export const SEED_FRAMEWORKS: CompetencyFramework[] = [{
  id: 'fw-fse-pe-draft',
  name: 'FSE Public Engagement Competencies (draft synthesis)',
  version: '0.2-draft-synthesis',
  source: 'Draft synthesised for FSE, informed by NCCPE and UKRI public-'
    + 'engagement good-practice expectations. The individual-competency '
    + 'framing and level wording are ours, NOT an official NCCPE/UKRI '
    + 'instrument. Pending Faculty review and adoption (backlog \u00a7A0); '
    + 'held as versioned data so a replacement drops in without code '
    + 'change and achievements recompute.',
  dimensions: [
    { id: 'planning', label: 'Purpose & planning',
      description: 'Clear aims, the right audience, and evaluation designed in from the start.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'planning.developing.1', text: 'Plans an activity with clear aims and an identified audience.' },
          { id: 'planning.developing.2', text: 'Considers timing, venue/format and basic risks appropriate to the audience.' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'planning.established.1', text: 'Designs activities around audience needs, with an evaluation plan from the outset.', promotionCriteriaRef: 'Social responsibility \u2014 contribution' },
          { id: 'planning.established.2', text: 'Plans realistically for effort and cost, and secures the resources needed.' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'planning.leading.1', text: 'Shapes engagement strategy beyond single activities and supports others to design well.', promotionCriteriaRef: 'Leadership \u2014 beyond own role' },
        ]},
      ]},
    { id: 'audiences', label: 'Audiences & inclusion',
      description: 'Reaching the people the Faculty most wants to reach, accessibly and safely.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'audiences.developing.1', text: 'Identifies who an activity is for and adapts content to them.' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'audiences.established.1', text: 'Reaches priority or under-served audiences deliberately, with access and safeguarding needs addressed in the design.', promotionCriteriaRef: 'Social responsibility \u2014 widening reach' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'audiences.leading.1', text: 'Builds sustained routes to hard-to-reach audiences that others can use.' },
        ]},
      ]},
    { id: 'delivery', label: 'Delivery & communication',
      description: 'Delivering engaging, two-way activity across formats \u2014 events and produced outputs alike.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'delivery.developing.1', text: 'Delivers engagement activity with support.' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'delivery.established.1', text: 'Delivers confidently across formats and adapts on the day.', promotionCriteriaRef: 'Social responsibility \u2014 sustained activity' },
          { id: 'delivery.established.2', text: 'Communicates research in genuinely two-way ways \u2014 listening and responding, not just presenting.' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'delivery.leading.1', text: 'Leads flagship activity and mentors other deliverers.', promotionCriteriaRef: 'Leadership \u2014 developing others' },
        ]},
      ]},
    { id: 'partnership', label: 'Partnership working',
      description: 'Working with schools, community, cultural and civic partners as equals.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'partnership.developing.1', text: 'Works effectively with an external partner on a single activity.' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'partnership.established.1', text: 'Sustains partner relationships across repeat activities, sharing purpose and credit.', promotionCriteriaRef: 'External engagement \u2014 relationships' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'partnership.leading.1', text: 'Brokers new strategic partnerships for the Faculty.' },
        ]},
      ]},
    { id: 'evaluation', label: 'Evaluation & learning',
      description: 'Knowing what difference an activity made, and acting on it.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'evaluation.developing.1', text: 'Collects basic feedback and reflects on what worked.' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'evaluation.established.1', text: 'Evaluates against intended outcomes and acts on the findings.', promotionCriteriaRef: 'Impact \u2014 evidence of change' },
          { id: 'evaluation.established.2', text: 'Completes evaluation promptly (within the Faculty window) so learning is usable.' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'evaluation.leading.1', text: 'Builds evaluation into programmes and shares learning across the Faculty.' },
        ]},
      ]},
    { id: 'leadership', label: 'Leadership & advocacy',
      description: 'Growing the Faculty\u2019s engagement culture beyond your own activity.',
      levels: [
        { id: 'developing', label: 'Developing', criteria: [
          { id: 'leadership.developing.1', text: 'Contributes to others\u2019 activities (co-delivery, support, evaluation).' },
        ]},
        { id: 'established', label: 'Established', criteria: [
          { id: 'leadership.established.1', text: 'Mentors colleagues into engagement and advocates for it locally.', promotionCriteriaRef: 'Leadership \u2014 developing others' },
        ]},
        { id: 'leading', label: 'Leading', criteria: [
          { id: 'leadership.leading.1', text: 'Represents and grows engagement at School/Faculty level; secures resource and recognition for it.', promotionCriteriaRef: 'Leadership \u2014 institutional contribution' },
        ]},
      ]},
  ],
  ...stamp,
}];

/** Illustrative evidence claims for the demo submitter — one verified
 *  (the currency of the capability axis and the promotion export), one
 *  self-asserted awaiting evidence/verification. */
export const SEED_CLAIMS: EvidenceClaim[] = [
  {
    id: 'clm-price-delivery', personEmail: people.price.email,
    frameworkId: 'fw-fse-pe-draft', criterionId: 'delivery.established.1',
    activityId: 'act-particle-lates',
    fieldRefs: ['deliver.observations'],
    note: 'Museum Lates delivery, sustained across the evening with format adaptations.',
    state: 'verified', verifier: ADMIN,
    createdAt: iso(-38, 9), updatedAt: iso(-35, 9),
  },
  {
    id: 'clm-price-evaluation', personEmail: people.price.email,
    frameworkId: 'fw-fse-pe-draft', criterionId: 'evaluation.developing.1',
    activityId: 'act-space-lecture',
    fieldRefs: ['report.learningPoints'],
    state: 'self_asserted',
    createdAt: iso(-10, 9), updatedAt: iso(-10, 9),
  },
];

export const DEMO_SUBMITTER: Person = people.price;

/* ---------- Guidance resources (v0.4.0 \u2014 touchstone \u00a74a) ----------
   Mirrors docs/RESOURCE_PLAN.md, which carries the content to-do list.
   'live' items have usable inline guidance now; 'placeholder' items are
   visible stubs so the gaps stay honest. External URLs are top-level
   only until verified (RESOURCE_PLAN R-links). */
const R = (r: Omit<Resource, 'createdAt' | 'updatedAt'>): Resource => ({ ...r, ...stamp });

export const SEED_RESOURCES: Resource[] = [
  // ---- Scoping ----
  R({ id: 'res-scope-howto', title: 'Scoping an engagement activity', kind: 'guide', status: 'live',
    summary: 'Aims, audience and fit \u2014 the three questions to answer before anything else.',
    body: 'Be able to say in one sentence what you want to change or achieve, and for whom. '
      + 'Name the audience precisely (\u201cyear 9s in east Manchester\u201d beats \u201cthe public\u201d), and check the fit: '
      + 'is this the best format for that audience, and is the timing realistic alongside your other commitments? '
      + 'If the answer to any of these is unclear, that\u2019s fine \u2014 record it here at Scoping and the FSE team can help you sharpen it.',
    targeting: { stages: ['scoping'] } }),
  R({ id: 'res-priority-audiences', title: 'Priority audiences \u2014 who the Faculty most wants to reach', kind: 'guide', status: 'placeholder',
    summary: 'The audiences and areas where your activity earns the most strategic value (and achievement credit).',
    body: '[Placeholder \u2014 the Faculty priority-audience list is being supplied; see RESOURCE_PLAN R-priority.]',
    targeting: { stages: ['scoping', 'plan'] } }),
  R({ id: 'res-grant-costing', title: 'Public-engagement grant routes & costing (incl. FSE team costs)', kind: 'guide', status: 'placeholder',
    summary: 'Where to apply, what to budget, and how to cost FSE Engagement team involvement.',
    body: '[Placeholder \u2014 FSE costing sheet to be added; see RESOURCE_PLAN R-costing.]',
    targeting: { stages: ['scoping', 'plan'], activityTypes: ['grant_application'] } }),
  R({ id: 'res-case-studies', title: 'Case studies \u2014 what good looks like in FSE', kind: 'case_study', status: 'placeholder',
    summary: 'Short examples of well-designed FSE activities, with what made them work.',
    targeting: { stages: ['scoping', 'plan'] } }),
  R({ id: 'res-nccpe', title: 'NCCPE \u2014 the national coordinating centre', kind: 'link', status: 'placeholder',
    summary: 'National definitions, quality frameworks and practical guides for public engagement.',
    url: 'https://www.publicengagement.ac.uk', targeting: { stages: ['scoping'] } }),

  // ---- Plan ----
  R({ id: 'res-eval-plan', title: 'Planning your evaluation', kind: 'guide', status: 'live',
    summary: 'Decide NOW how you\u2019ll know it worked \u2014 you\u2019ll complete this at Report & Evaluate.',
    body: 'Write down: (1) what change or reaction you\u2019re looking for; (2) the simplest evidence that would show it '
      + '(headcount, comment cards, a show of hands, follow-up sign-ups); (3) who collects it on the day. '
      + 'Put this in the \u201cEvaluation approach\u201d field \u2014 at Report & Evaluate you\u2019ll be asked to complete it. '
      + 'The Faculty also has core questions it always wants answered (audience reached, what participants took away, what you\u2019d change) \u2014 '
      + 'a structured version of this is coming; for now cover those three in your approach.',
    targeting: { stages: ['plan'] } }),
  R({ id: 'res-risk-template', title: 'Risk assessment \u2014 template & how-to', kind: 'template', status: 'placeholder',
    summary: 'The University RA template and a short guide to completing it for engagement events.',
    body: '[Placeholder \u2014 canonical UoM link to be added; see RESOURCE_PLAN R-templates.]',
    targeting: { stages: ['plan'], activityTypes: ['public_event', 'schools_outreach', 'community_partnership', 'public_lecture', 'festival', 'exhibition', 'workshop', 'citizen_science'] } }),
  R({ id: 'res-safeguarding', title: 'Safeguarding essentials', kind: 'policy', status: 'placeholder',
    summary: 'What you must have in place when working with children, young people or vulnerable adults.',
    body: '[Placeholder \u2014 canonical UoM link to be added; see RESOURCE_PLAN R-templates.]',
    targeting: { stages: ['plan'], audiences: ['primary', 'secondary', 'post16', 'families', 'community_groups'] } }),
  R({ id: 'res-accessibility', title: 'Accessibility & inclusion checklist', kind: 'tool', status: 'live',
    summary: 'Venue, materials, communications \u2014 the checks that make your activity open to everyone.',
    body: 'Work through four areas as you plan. Venue: step-free access on a route you have actually walked, '
      + 'accessible toilets, a quiet space if the activity is busy or loud, and seating for anyone who needs it. '
      + 'Materials: readable fonts and strong colour contrast, plain-English text, handouts available large-print or digital on request, '
      + 'and never colour alone to carry meaning. Communications: state the accessibility provision up front so people can choose to come, '
      + 'give a named contact for access requirements, and ask about needs (mobility, sensory, communication, dietary) when people sign up rather than on the day. '
      + 'People and cost: brief facilitators to offer help without assuming it, and remember that timing, location and price decide who can realistically take part. '
      + 'When in doubt, ask your audience what would make it work for them \u2014 that question is itself good inclusive practice.',
    targeting: { stages: ['plan'] } }),
  R({ id: 'res-support-costing', title: 'What FSE support covers (and costs)', kind: 'guide', status: 'placeholder',
    summary: 'You\u2019ve requested FSE support \u2014 here\u2019s what the team can provide and how it\u2019s costed.',
    body: '[Placeholder \u2014 FSE costing sheet to be added; see RESOURCE_PLAN R-costing.]',
    targeting: { stages: ['plan'], supportRequested: true } }),
  R({ id: 'res-ukri', title: 'UKRI \u2014 expectations for engaged research', kind: 'link', status: 'placeholder',
    summary: 'What the major funder expects public engagement to look like in funded research.',
    url: 'https://www.ukri.org', targeting: { stages: ['plan'] } }),

  // ---- Deliver ----
  R({ id: 'res-attendance', title: 'Capturing attendance and reach well', kind: 'guide', status: 'live',
    summary: 'Counts vs estimates, and why the basis matters for the HE-BCI return.',
    body: 'Record an actual headcount where you can (registration lists, clickers, door counts). '
      + 'Where you can\u2019t \u2014 festivals, exhibitions, drop-ins \u2014 a good-faith estimate is fine: mark the basis as \u201cestimated\u201d. '
      + 'Record online reach separately: livestream and recording views, broadcast audiences, readers. Leave out anyone already counted in the room, '
      + 'and leave it blank rather than guessing. The two figures are reported side by side and never added together.',
    targeting: { stages: ['deliver'] } }),
  R({ id: 'res-effort', title: 'Recording effort \u2014 planning vs delivery time', kind: 'guide', status: 'live',
    summary: 'What counts where, in days (1 day = 8 hours), across everyone involved.',
    body: 'Planning time (on the Plan step) covers design, preparation, partner liaison and materials \u2014 everyone\u2019s time, not just yours. '
      + 'Delivery time (here) covers the activity itself plus setup and travel on the day. '
      + 'Days, not hours: 1 day = 8 hours, so an afternoon \u2248 0.5. Honest estimates are exactly what\u2019s wanted \u2014 this is how the Faculty evidences the real cost of engagement.',
    targeting: { stages: ['deliver', 'plan'] } }),
  R({ id: 'res-nonevent-log', title: 'Logging non-event outputs', kind: 'guide', status: 'live',
    summary: 'Creative works, kit, and writing: what \u201cdelivery\u201d means when there\u2019s no event date.',
    body: 'For produced outputs \u2014 an art piece, a kit, a written piece, a submitted grant application \u2014 \u201cDeliver\u201d means the thing exists or was submitted. '
      + 'Use the date it was completed/published/submitted as the delivered date, put where it lives (gallery, URL, repository) in \u201cvenue\u201d, '
      + 'and record its audience so far where the form asks for it: online for views, downloads and readers, in person for visitors or users. A grant application asks for the amount requested instead.',
    targeting: { stages: ['deliver'], activityTypes: ['creative_work', 'written_output', 'artefact_kit', 'grant_application', 'programme_participation', 'media', 'digital_online'] } }),
  R({ id: 'res-media-consent', title: 'Photography, consent & media permissions', kind: 'policy', status: 'live',
    summary: 'When you need written consent for photos and film, and how to handle children\u2019s images.',
    body: 'If you photograph or film participants, you need their informed consent before you capture, use or share the images \u2014 '
      + 'a verbal \u201cis this OK?\u201d is not enough where images will be published. Collect written consent, and say specifically where images may appear (social media, press, University website, reports). '
      + 'Children and vulnerable adults: consent comes from a parent or guardian, and schools often have their own photo-permission position \u2014 check it before the day and honour any \u201cno photos\u201d list. '
      + 'Offer a clear way to opt out on the day (a lanyard colour or sticker works well) and brief any photographer on it. '
      + 'Keep signed consent with the activity record, store images no longer than you need them, and never tag or name a child. '
      + 'When this activity is HEAT-eligible, participant consent forms are collected here but the participant data itself goes to HEAT \u2014 it never enters this system.',
    targeting: { stages: ['deliver'], activityTypes: ['public_event', 'schools_outreach', 'community_partnership', 'public_lecture', 'festival', 'exhibition', 'workshop', 'citizen_science', 'media'] } }),

  // ---- Report & Evaluate ----
  R({ id: 'res-eval-complete', title: 'Completing your evaluation', kind: 'guide', status: 'live',
    summary: 'Close the loop on the plan you made \u2014 quickly, while it\u2019s fresh.',
    body: 'Go back to the evaluation approach you wrote at Plan and answer it honestly: what evidence did you collect, what did it show, '
      + 'and what would you change next time? Short and prompt beats long and late \u2014 the Faculty target is evaluation within the window '
      + '(default 14 days of delivery). Quotes and specifics are worth more than adjectives.',
    targeting: { stages: ['report'] } }),
  R({ id: 'res-impact-evidence', title: 'Turning evaluation into impact evidence', kind: 'guide', status: 'live',
    summary: 'How to write up outcomes so they\u2019re usable in REF impact narratives and funder reports.',
    body: 'Impact is a change in someone or something beyond academia \u2014 in knowledge, attitude, behaviour, practice or policy \u2014 and it needs evidence, not assertion. '
      + 'As you write up, separate reach (how many, who) from significance (what actually changed, and how much). '
      + 'Capture evidence in a form you could cite later: dated survey results with the question wording, direct quotes attributed to a role (\u201ca Year 10 teacher at a partner school\u201d), '
      + 'short testimonials, before/after measures, and any onward action a partner took because of the activity. '
      + 'Keep the raw materials \u2014 anonymised datasets, feedback forms, correspondence, photos with consent \u2014 linked from the record; a REF case study or a funder report is far easier to write when the trail already exists. '
      + 'Note what did NOT work too: honest limitations make a stronger, more credible narrative.',
    targeting: { stages: ['report'] } }),

  // ---- Cross-stage ----
  R({ id: 'res-fse-offer', title: 'What the FSE Engagement team can do for you', kind: 'guide', status: 'live',
    summary: 'Advice, funding routes, training, venues, partners \u2014 the standing offer.',
    body: 'The FSE Engagement team is here to make your engagement easier and better, at any stage. We can help you: shape an idea and find the right audience; '
      + 'identify funding routes and cost a bid (including our own team\u2019s time); connect you with partner schools, community organisations and cultural venues we already work with; '
      + 'review a risk assessment or point you to the right University policy; plan an evaluation that will stand up in a report; and turn a finished activity into impact evidence and reporting for HE-BCI and HEAT. '
      + 'We also run training and share what has worked well across the Faculty. '
      + 'Flag \u201cI\u2019ll need FSE support\u201d on your record and it routes to us for a quick review at the right point \u2014 or just get in touch early; the sooner we know, the more we can do.',
    targeting: {} }),

  /* ---- Type/audience-targeted items (v0.5.0) ----
     Added so the guidance panel's contextuality is VISIBLE in the demo:
     change the activity type or audience and the offer changes.
     Placeholder bodies pending real content (RESOURCE_PLAN). */
  R({ id: 'res-media-prep', title: 'Media interview preparation', kind: 'guide', status: 'placeholder',
    summary: 'Key messages, bridging, and what to agree with the journalist beforehand.',
    targeting: { stages: ['plan', 'deliver'], activityTypes: ['media'] } }),
  R({ id: 'res-exhibition-logistics', title: 'Exhibitions — logistics, insurance & invigilation', kind: 'guide', status: 'placeholder',
    summary: 'Loans, transport, display cases and the questions venues will ask you.',
    targeting: { stages: ['plan'], activityTypes: ['exhibition', 'artefact_kit'] } }),
  R({ id: 'res-festival-crowds', title: 'Festivals & fairs — working a high-footfall stand', kind: 'guide', status: 'placeholder',
    summary: 'Staffing rotas, crowd flow, and capturing anything useful amid the chaos.',
    targeting: { stages: ['plan', 'deliver'], activityTypes: ['festival'] } }),
  R({ id: 'res-citsci-ethics', title: 'Citizen science — ethics, data protection & credit', kind: 'policy', status: 'placeholder',
    summary: 'What volunteers must be told, how their data is handled, and how they get credited.',
    targeting: { stages: ['plan'], activityTypes: ['citizen_science'] } }),
  R({ id: 'res-digital-access', title: 'Online events — platforms, captions & moderation', kind: 'guide', status: 'placeholder',
    summary: 'Choosing a platform, live captions, and keeping the chat a good place to be.',
    targeting: { stages: ['plan'], activityTypes: ['digital_online'] } }),
  R({ id: 'res-policy-briefing', title: 'Writing for policymakers', kind: 'guide', status: 'placeholder',
    summary: 'Policy-brief structure and how to follow up so the engagement lands.',
    targeting: { stages: ['plan', 'report'], activityTypes: ['policy_engagement'] } }),
  R({ id: 'res-schools-logistics', title: 'Working with schools — booking, DBS & timings', kind: 'guide', status: 'placeholder',
    summary: 'Term dates, teacher contact etiquette, DBS requirements and what to send ahead.',
    targeting: { stages: ['plan'], activityTypes: ['schools_outreach'], audiences: ['primary', 'secondary', 'post16', 'teachers'] } }),
  R({ id: 'res-underserved', title: 'Reaching under-served audiences well', kind: 'guide', status: 'placeholder',
    summary: 'Partnering with trusted community organisations rather than parachuting in.',
    targeting: { priorityAudienceOnly: true } }),
];

/* ---------- Collaboration pinboard (v3 — the discovery surface) ----------

   Self-authored requests for collaboration: the ONLY cross-staff
   visibility surface. Activity records stay contributor-only. One
   seeded post is already expired so the board's expiry behaviour is
   visible (owner + FSE still see it). */

export const SEED_COLLAB_REQUESTS: CollaborationRequest[] = [
  {
    id: 'col-lightwaves', title: 'Physicist wanted: light & sound installation bid',
    description: 'Putting together a Lightwaves commission bid for an interactive electromagnetic-spectrum installation with a digital artist. The physics needs to be right and playable.',
    lookingFor: 'A physicist (optics/EM) to co-design the interactive elements and sanity-check the science; ~2 days before the September deadline.',
    postedBy: people.rivera, department: 'eee',
    activityTypes: ['creative_work', 'grant_application'], audiences: ['general_public', 'families'],
    activityId: 'act-lightwaves-bid',
    expiresAt: iso(45), status: 'open',
    createdAt: iso(-3, 10), updatedAt: iso(-3, 10),
  },
  {
    id: 'col-bridge-volunteers', title: 'Volunteers for the big bridge build day',
    description: 'Engineering challenge day on campus — eight schools, ~200 pupils building model bridges. Great fun, genuinely useful.',
    lookingFor: 'Six colleagues or PGRs to run judging stations for the day (full day, lunch provided). No prior outreach experience needed.',
    postedBy: people.lee, department: 'mace',
    activityTypes: ['schools_outreach'], audiences: ['secondary'],
    activityId: 'act-bridge-build',
    expiresAt: iso(30), status: 'open',
    createdAt: iso(-5, 12), updatedAt: iso(-5, 12),
  },
  {
    id: 'col-eval-buddy', title: 'Evaluation buddy for community climate work',
    description: 'The climate café format is working but the evaluation is thin. Looking for someone who enjoys evaluation design to help build a light-touch approach residents will actually engage with.',
    lookingFor: 'Anyone with social-research or evaluation experience; a couple of hours to start.',
    postedBy: people.patel, department: 'earth_env',
    activityTypes: ['community_partnership'], audiences: ['community_groups'],
    expiresAt: iso(60), status: 'open',
    createdAt: iso(-1, 9), updatedAt: iso(-1, 9),
  },
  {
    // Expired: off the public board, still visible to owner + FSE.
    id: 'col-podcast-guests', title: 'Podcast pilot — looking for researcher guests',
    description: 'Short-run podcast profiling FSE researchers (since consolidated with the central University podcast).',
    lookingFor: 'Researchers happy to be interviewed about their work for ~30 minutes.',
    postedBy: people.team, department: 'fse_faculty',
    activityTypes: ['media'], audiences: ['general_public'],
    activityId: 'act-podcast',
    expiresAt: iso(-12), status: 'open',
    createdAt: iso(-28, 9), updatedAt: iso(-28, 9),
  },
];
