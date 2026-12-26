import type {
  Stage, DepartmentId, ActivityTypeId, AudienceTypeId, StrategicPriorityId,
  ContributorRole, HebciCategory, Activity, StrategicPriority,
} from './types';

/* ============================================================
   Controlled vocabularies + display metadata.
   At Stage 2 these become small Postgres reference tables (or stay
   here as the source of truth and are mirrored for validation).
   ============================================================ */

/** Per-stage metadata: label, the CSS token that colours it, and a
 *  one-line description. The `token` maps to a --stage-* custom
 *  property in tokens.css so the colour system is defined in one place. */
export const STAGE_META: Record<Stage, {
  label: string;
  short: string;
  token: string;
  tx: string;
  soft: string;
  blurb: string;
  terminal: boolean;
}> = {
  scoping:   { label: 'Scoping', short: 'Scoping', token: 'var(--stage-scoping)', tx: 'var(--stage-scoping-tx)', soft: 'var(--stage-scoping-soft)', blurb: 'An early idea or intention, before resources are committed.', terminal: false },
  plan:      { label: 'Plan', short: 'Plan', token: 'var(--stage-plan)', tx: 'var(--stage-plan-tx)', soft: 'var(--stage-plan-soft)', blurb: 'The confirmed activity: aims, audience, logistics and evaluation.', terminal: false },
  deliver:   { label: 'Deliver', short: 'Deliver', token: 'var(--stage-deliver)', tx: 'var(--stage-deliver-tx)', soft: 'var(--stage-deliver-soft)', blurb: 'What actually happened — attendance, reach and adjustments.', terminal: false },
  report:    { label: 'Report & evaluate', short: 'Report', token: 'var(--stage-report)', tx: 'var(--stage-report-tx)', soft: 'var(--stage-report-soft)', blurb: 'Outcomes, reflection and evidence for impact.', terminal: false },
  closed:    { label: 'Closed', short: 'Closed', token: 'var(--stage-closed)', tx: 'var(--stage-closed-tx)', soft: 'var(--stage-closed-soft)', blurb: 'Finalised and locked. Counts towards reporting.', terminal: true },
  cancelled: { label: 'Cancelled', short: 'Cancelled', token: 'var(--stage-cancelled)', tx: 'var(--stage-cancelled-tx)', soft: 'var(--stage-cancelled-soft)', blurb: 'Did not go ahead. Kept for the record, out of the live pipeline.', terminal: true },
};

/** Ordered live stages for rails and funnels. */
export const STAGE_ORDER: Stage[] = ['scoping', 'plan', 'deliver', 'report', 'closed'];

export const DEPARTMENTS: { id: DepartmentId; label: string }[] = [
  { id: 'physics_astronomy', label: 'Physics & Astronomy' },
  { id: 'chemistry', label: 'Chemistry' },
  { id: 'eee', label: 'Electrical & Electronic Engineering' },
  { id: 'mace', label: 'Mechanical, Aerospace & Civil Engineering' },
  { id: 'materials', label: 'Materials' },
  { id: 'computer_science', label: 'Computer Science' },
  { id: 'maths', label: 'Mathematics' },
  { id: 'natural_sciences', label: 'Natural Sciences' },
  { id: 'earth_env', label: 'Earth & Environmental Sciences' },
  { id: 'fse_faculty', label: 'FSE (Faculty-wide)' },
];

/** Activity types carry the HE-BCI Table 5 defaults: which return
 *  category the type maps to, and whether it passes the knowledge-
 *  exchange eligibility test BY DEFAULT. Per-activity overrides live on
 *  Activity.hebci (e.g. an otherwise-eligible type whose primary purpose
 *  this time is WP/recruitment — excluded from Table 5). */
export const ACTIVITY_TYPES: {
  id: ActivityTypeId; label: string;
  hebciCategory: HebciCategory; hebciEligibleDefault: boolean;
}[] = [
  { id: 'public_event', label: 'Public event', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'schools_outreach', label: 'Schools outreach', hebciCategory: 'other', hebciEligibleDefault: false }, // primary purpose usually WP/recruitment
  { id: 'community_partnership', label: 'Community partnership', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'public_lecture', label: 'Public lecture', hebciCategory: 'public_lecture', hebciEligibleDefault: true },
  { id: 'festival', label: 'Festival / fair', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'media', label: 'Media appearance', hebciCategory: 'other', hebciEligibleDefault: false }, // not an attended event
  { id: 'digital_online', label: 'Digital / online', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'exhibition', label: 'Exhibition', hebciCategory: 'exhibition', hebciEligibleDefault: true },
  { id: 'workshop', label: 'Workshop', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'citizen_science', label: 'Citizen science', hebciCategory: 'other', hebciEligibleDefault: true },
  { id: 'policy_engagement', label: 'Policy engagement', hebciCategory: 'other', hebciEligibleDefault: false }, // not public-event attendance
  // v0.4.0 — non-event outputs (touchstone §2). Table 5 counts ATTENDED
  // events, so production-type activities default ineligible; override
  // per activity when the output culminates in an attended event (e.g.
  // a performed piece → performance_arts, eligible).
  { id: 'creative_work', label: 'Creative / artistic work', hebciCategory: 'performance_arts', hebciEligibleDefault: false },
  { id: 'written_output', label: 'Written output for the public', hebciCategory: 'other', hebciEligibleDefault: false },
  { id: 'artefact_kit', label: 'Kit / resource / artefact production', hebciCategory: 'other', hebciEligibleDefault: false },
  { id: 'grant_application', label: 'Engagement grant application', hebciCategory: 'other', hebciEligibleDefault: false },
  { id: 'programme_participation', label: 'Participation in external programme', hebciCategory: 'other', hebciEligibleDefault: false },
];

/* ---------- Deliver profiles (v3 — touchstone §2, review U1) ----------

   The lifecycle must not silently assume an attended, dated event.
   Each activity type declares which Deliver semantics apply: an
   attended EVENT (a date it happened, a venue, attendance) or a
   produced OUTPUT (a date completed / published / submitted, a place
   it lives). Which audience figures apply is per type (v6): in person,
   online, both, or — for a grant application — neither. The Deliver form
   reads this; the engine's date logic (plannedDate → auto-eligible,
   deliver.eventDate = actuals) is untouched. */

export type DeliverMode = 'event' | 'output';

export interface DeliverProfile {
  mode: DeliverMode;
  dateLabel: string;        // label for deliver.eventDate
  dateHint: string;
  placeLabel: string;       // label for deliver.venue
  placeHint?: string;
  showAttendance: boolean;  // people reached in person, + HE-BCI basis
  attendanceLabel: string;
  showOnline: boolean;      // people reached online, by broadcast or in print
  onlineLabel: string;
  onlineHint: string;
  showAmount: boolean;      // grant applications: £ requested, not people
  stageBlurb: string;       // replaces the generic "what actually happened"
}

const EVENT_PROFILE: DeliverProfile = {
  mode: 'event',
  dateLabel: 'Date delivered',
  dateHint: 'The actual date — the forward plan lives in the Plan tab',
  placeLabel: 'Venue / location',
  showAttendance: true,
  attendanceLabel: 'Attendance (in person)',
  showOnline: true,
  onlineLabel: 'Online reach',
  onlineHint: 'Livestream, recording or broadcast audience. Leave out anyone in the room; leave blank if not known',
  showAmount: false,
  stageBlurb: 'What actually happened',
};

const OUTPUT_PROFILE: DeliverProfile = {
  mode: 'output',
  dateLabel: 'Date completed / published',
  dateHint: 'When the output was finished, released or submitted — the target date lives in the Plan tab',
  placeLabel: 'Where it lives',
  placeHint: 'URL, repository, venue of display, journal…',
  showAttendance: true,
  attendanceLabel: 'Reached in person (if any)',
  showOnline: true,
  onlineLabel: 'Online reach (if any)',
  onlineHint: 'Views, downloads or readers so far. Leave blank if not known',
  showAmount: false,
  stageBlurb: 'The finished output',
};

/** Per-type overrides where the generic wording isn't right. */
const DELIVER_OVERRIDES: Partial<Record<ActivityTypeId, Partial<DeliverProfile>>> = {
  media: {
    dateLabel: 'Date aired / published', showAttendance: false,
    onlineLabel: 'Online reach', onlineHint: 'Broadcast, online and print audiences all count here',
  },
  written_output: {
    dateLabel: 'Date published', showAttendance: false,
    onlineLabel: 'Online reach', onlineHint: 'Readers so far, online or in print',
  },
  grant_application: {
    dateLabel: 'Date submitted', dateHint: 'When the application went in',
    placeLabel: 'Funder / scheme', placeHint: 'Who it went to',
    showAttendance: false, showOnline: false, showAmount: true,
  },
  programme_participation: { dateLabel: 'Date completed', placeLabel: 'Programme / host' },
  digital_online: { onlineLabel: 'Online reach (views / participants)', onlineHint: 'Leave blank if not known' },
};

const DELIVER_MODES: Record<ActivityTypeId, DeliverMode> = {
  public_event: 'event', schools_outreach: 'event', community_partnership: 'event',
  public_lecture: 'event', festival: 'event', digital_online: 'event',
  exhibition: 'event', workshop: 'event', citizen_science: 'event',
  policy_engagement: 'event',
  media: 'output', creative_work: 'output', written_output: 'output',
  artefact_kit: 'output', grant_application: 'output', programme_participation: 'output',
};

/** The effective Deliver profile for an activity type. */
export function deliverProfile(type: ActivityTypeId): DeliverProfile {
  const base = DELIVER_MODES[type] === 'output' ? OUTPUT_PROFILE : EVENT_PROFILE;
  return { ...base, ...(DELIVER_OVERRIDES[type] ?? {}) };
}

export const HEBCI_CATEGORY_LABELS: Record<HebciCategory, string> = {
  public_lecture: 'Public lecture',
  performance_arts: 'Performance arts',
  exhibition: 'Exhibition',
  museum_education: 'Museum education',
  other: 'Other',
};

/** Resolve an activity's effective HE-BCI status: per-activity override
 *  first, then the type defaults. */
export function resolveHebci(a: Pick<Activity, 'activityType' | 'hebci'>): {
  eligible: boolean; category: HebciCategory;
  source: 'override' | 'default'; exclusionReason?: string;
} {
  const t = ACTIVITY_TYPES.find(x => x.id === a.activityType);
  const eligible = a.hebci?.eligible ?? t?.hebciEligibleDefault ?? false;
  const category = a.hebci?.category ?? t?.hebciCategory ?? 'other';
  const source = (a.hebci?.eligible !== undefined || a.hebci?.category !== undefined) ? 'override' as const : 'default' as const;
  return { eligible, category, source, exclusionReason: a.hebci?.exclusionReason };
}

/** Contributor roles + display labels. `led` is the accountable person
 *  (exactly one per activity) — kept distinct from every other role
 *  because achievement/accreditation credit differs by involvement. */
export const CONTRIBUTOR_ROLES: { id: ContributorRole; label: string }[] = [
  { id: 'led', label: 'Led' },
  { id: 'co_delivered', label: 'Co-delivered' },
  { id: 'evaluated', label: 'Evaluated' },
  { id: 'mentored', label: 'Mentored' },
  { id: 'supported', label: 'Supported' },
];
export const contributorRoleLabel = (id: ContributorRole) =>
  CONTRIBUTOR_ROLES.find(r => r.id === id)?.label ?? id;

export const AUDIENCE_TYPES: { id: AudienceTypeId; label: string }[] = [
  { id: 'primary', label: 'Primary (KS1–2)' },
  { id: 'secondary', label: 'Secondary (KS3–4)' },
  { id: 'post16', label: 'Post-16' },
  { id: 'families', label: 'Families' },
  { id: 'general_public', label: 'General public' },
  { id: 'community_groups', label: 'Community groups' },
  { id: 'teachers', label: 'Teachers' },
  { id: 'policymakers', label: 'Policymakers' },
  { id: 'industry', label: 'Industry' },
  { id: 'hard_to_reach', label: 'Under-served groups' },
];

/** SEED for the StrategicPriority collection (v2: priorities are
 *  runtime DATA, not this compile-time list — see seed.ts, which builds
 *  StrategicPriority records from these ids so existing activity
 *  references stay valid). UI reads priorities from the store; this
 *  list remains only as the seed source and a label fallback. */
export const STRATEGIC_THEMES: { id: StrategicPriorityId; label: string }[] = [
  { id: 'social_responsibility', label: 'Social responsibility' },
  { id: 'widening_participation', label: 'Widening participation' },
  { id: 'research_impact', label: 'Research impact' },
  { id: 'net_zero', label: 'Net zero & sustainability' },
  { id: 'health_inequalities', label: 'Health inequalities' },
  { id: 'digital_futures', label: 'Digital futures' },
  { id: 'civic_manchester', label: 'Civic Manchester' },
];

/* ---- Label lookup helpers ---- */
const lookup = <T extends string>(list: { id: T; label: string }[]) => {
  const m = new Map(list.map(x => [x.id, x.label]));
  return (id: T) => m.get(id) ?? id;
};
export const departmentLabel = lookup(DEPARTMENTS);
export const activityTypeLabel = lookup(ACTIVITY_TYPES);
export const audienceLabel = lookup(AUDIENCE_TYPES);

/** Priority labels come from the runtime collection; the old vocab is
 *  only a fallback for ids that predate it. */
export function priorityLabel(id: StrategicPriorityId, priorities?: StrategicPriority[] | null): string {
  return priorities?.find(p => p.id === id)?.label
    ?? STRATEGIC_THEMES.find(t => t.id === id)?.label
    ?? id;
}
