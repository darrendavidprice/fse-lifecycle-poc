/* ============================================================
   Data model — the single source of truth for an engagement
   "activity" and the entities around it. One activity record
   travels the whole lifecycle.

   The same shapes are served today by the LocalStorage adapters
   and, later, by Supabase (Postgres + Auth). Keep these stable;
   adapters translate to/from them. Stage-specific blocks are
   nested so they map cleanly onto Postgres JSONB columns;
   contributors/partners become proper child/join tables at
   Stage 2 (see docs/MIGRATION.md).

   v2 (2026-07-04, schema round): contributors[] replaces owner;
   PartnerOrganisation / StrategicPriority / CompetencyFramework /
   EvidenceClaim entities; plannedDate split from the delivered
   date; HE-BCI return fields; accreditationPoints removed.

   v3 (2026-07-05, §S2 round): the structured evaluation model
   (EvaluationCoreSet collection; the instrument SNAPSHOTTED into
   plan.evaluationPlan at Plan and answered in
   report.evaluationResponses); approval state recorded on
   AuditEntry (removes the audit string-matching in metrics);
   CollaborationRequest (the discovery pinboard — records
   themselves stay visible only to their contributors + FSE).

   v4 (2026-07-06, HEAT round): HEAT workflow support. A top-level
   `heatEligible` flag (drives the returns-readiness surfaces and the
   table filter) and a lightweight `heat` process checklist on the
   Deliver block (consent forms collected → data uploaded to HEAT →
   upload date). The migration is purely additive — old stores read
   forward unchanged. NO learner PII enters this system: participant
   data is collected via consent forms at the activity and lives in
   HEAT (Kent-hosted); the checklist tracks the ACTIVITY's admin
   steps, not individual learners.
   v5 (2026-07-08, v0.7.0 round): the verification reframe. Closure
   from Report is submitter-initiated for self-directed activity;
   FSE sign-off becomes VERIFICATION — a status, not a blocking gate.
   Activities that used FSE support keep a real gate (fair exchange).
   Adds `verified` / `verifiedAt` / `verifiedBy` (additive; a self-
   reported record has verified=false and still counts). Verified
   records are the currency of statutory returns and the CV/promotion
   exports. The achievement model (volume × priority weight + verified
   competency claims + milestone goals) is DERIVED from existing data,
   recomputable, and keyed by contributor identity (→ Entra OID at
   Stage 2), so no per-user rows are hand-kept.
   v6 (2026-12-26, v0.8.0 round): reach split in two. `attendance` is
   the in-person figure and `onlineReach` the online, broadcast or
   print one; they are never added together, because audiences overlap.
   A grant application's amount moves to `amountRequested`. The single
   `actualReach` is gone: where its meaning was unclear the old figure
   is held in `legacyReach` until the lead confirms it.
   ============================================================ */

/** Bump when the persisted Activity shape changes incompatibly.
 *  The LocalStorage layer migrates old stores forward on load. */
export const SCHEMA_VERSION = 6;

/** The five lifecycle stages, plus the two terminal states.
 *  `closed` and `cancelled` are terminal: `closed` = it happened and
 *  the record is finalised; `cancelled` = it never materialised. */
export type Stage =
  | 'scoping'    // early idea / intent, lightweight
  | 'plan'       // formalised activity
  | 'deliver'    // execution / actuals
  | 'report'     // outcomes + evaluation
  | 'closed'     // finalised, locked (terminal)
  | 'cancelled'; // abandoned before completion (terminal)

/** The live (non-terminal) stages, in order. */
export const LIVE_STAGES: Stage[] = ['scoping', 'plan', 'deliver', 'report'];

/** Approval state at a gate. Approval is only required in two places:
 *  (1) leaving Scoping/Plan WHEN FSE support is requested;
 *  (2) closing from Report & Evaluate.
 *  Everywhere else this stays `not_required`. */
export type ApprovalState =
  | 'not_required'
  | 'pending'            // submitted to FSE, awaiting a decision
  | 'approved'
  | 'changes_requested'; // sent back to the submitter

/** Who did a thing (contribution + audit). In the SSO era this is an
 *  Entra identity; in the prototype it's a seeded person or the role. */
export interface Person {
  name: string;
  email: string;          // expected @manchester.ac.uk — the stable key
  department?: DepartmentId;
}

/* ---------- Contributors (replaces single `owner`, v2) ---------- */

/** How a person contributed. Exactly one contributor per activity holds
 *  `led` (soft-enforced) — the accountable person, and what maps to the
 *  M365/Entra identity for ownership + RLS at Stage 2. The distinction
 *  between roles matters for the accreditation layer: competency
 *  evidence and volume credit differ by how you were involved. */
export type ContributorRole =
  | 'led'           // the accountable lead (exactly one)
  | 'co_delivered'  // delivered alongside the lead
  | 'evaluated'     // ran or wrote the evaluation
  | 'mentored'      // guided a less experienced colleague
  | 'supported';    // logistics, comms, other support

export interface Contributor {
  person: Person;
  role: ContributorRole;
}

/** The accountable lead (role `led`), falling back to the first
 *  contributor if a record has drifted. */
export function leadOf(a: { contributors: Contributor[] }): Person {
  return (a.contributors.find(c => c.role === 'led') ?? a.contributors[0])?.person
    ?? { name: 'Unknown', email: 'unknown@manchester.ac.uk' };
}

/** Is this email any contributor on the activity? */
export function isContributor(a: { contributors: Contributor[] }, email: string): boolean {
  return a.contributors.some(c => c.person.email === email);
}

/** This email's role on the activity, if any. */
export function contributorRoleOf(a: { contributors: Contributor[] }, email: string): ContributorRole | undefined {
  return a.contributors.find(c => c.person.email === email)?.role;
}

/** One immutable entry in an activity's history. Every stage move,
 *  approval decision, and support request appends one of these. */
export interface AuditEntry {
  at: string;             // ISO timestamp
  by: string;             // actor name/email
  fromStage?: Stage;
  toStage?: Stage;
  action: string;         // human-readable: "Requested FSE support", "Approved to close", …
  note?: string;
  /** v3: the approval state SET BY this transition, when it set one.
   *  Present only on gate-relevant entries (submissions, decisions,
   *  reopen). Metrics read this directly; the old ACTIONS label
   *  matching remains only as a fallback for pre-v3 entries. */
  approval?: ApprovalState;
}

/** The ONE place the historical audit-action labels map to approval
 *  states — used by the v2→v3 store migration and the seed backfill.
 *  After v3, `transition()` records the state directly and this map is
 *  never consulted for new entries. */
export function approvalForAuditAction(action: string): ApprovalState | undefined {
  if (action === 'Requested FSE support' || action === 'Submitted evaluation for closure') return 'pending';
  if (action === 'Approved and closed' || action.startsWith('Approved support — advanced to ')) return 'approved';
  if (action === 'Sent back for changes') return 'changes_requested';
  if (action === 'Reopened closed record') return 'not_required';
  return undefined;
}

/** A simulated notification. Stage 1 doesn't send email; it logs what
 *  WOULD be sent so the flow is visible. Stage 2 swaps this for a real
 *  ESP / Graph send, keeping the same shape for the on-record log. */
export interface SimulatedEmail {
  at: string;             // ISO timestamp
  to: string;             // recipient (submitter or FSE team)
  subject: string;
  body: string;
  trigger: string;        // what caused it: "support_requested", "reminder_overdue_eval", …
  channel: 'email' | 'teams';
}

/* ---------- Controlled-vocabulary term ids (see vocabularies.ts) ---------- */

export type DepartmentId =
  | 'physics_astronomy' | 'chemistry' | 'eee' | 'mace' | 'materials'
  | 'computer_science' | 'maths' | 'natural_sciences' | 'earth_env' | 'fse_faculty';

export type ActivityTypeId =
  | 'public_event' | 'schools_outreach' | 'community_partnership'
  | 'public_lecture' | 'festival' | 'media' | 'digital_online'
  | 'exhibition' | 'workshop' | 'citizen_science' | 'policy_engagement'
  // v0.4.0 (touchstones): engagement is broader than attended events —
  | 'creative_work'            // production of art pieces, performances, installations
  | 'written_output'           // write-ups, articles, books for public audiences
  | 'artefact_kit'             // production of new kit / resources / demo artefacts
  | 'grant_application'        // applying for public-engagement funding
  | 'programme_participation'; // taking part in a programme run by others

export type AudienceTypeId =
  | 'primary' | 'secondary' | 'post16' | 'families' | 'general_public'
  | 'community_groups' | 'teachers' | 'policymakers' | 'industry' | 'hard_to_reach';

/** v2: strategic priorities are configurable DATA (a collection), not a
 *  compile-time union. Ids are strings referencing StrategicPriority
 *  records; the initial set is seeded from the old themes vocabulary so
 *  existing ids remain valid. The Activity field keeps its `themes`
 *  name for continuity. */
export type StrategicPriorityId = string;

/* ---------- Reference entities (own collections, v2) ---------- */

/** A partner organisation — the CRM core. Repeat relationships, key
 *  contacts, and eventually dormancy + partnership quality live here.
 *  Free-text partner names on scoping remain for unmatched mentions;
 *  reconciliation is a back-office job. */
export interface PartnerOrganisation {
  id: string;
  name: string;
  sector?: 'school' | 'college' | 'community' | 'cultural' | 'industry'
    | 'public_sector' | 'charity' | 'other';
  contacts?: { name: string; email?: string; role?: string }[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/** A configurable Faculty strategic priority. Weight feeds the volume
 *  axis of the accreditation model; target feeds targets-vs-actuals
 *  reporting. FSE-administrable at Stage 1+ (CRUD UI in backlog A0). */
export interface StrategicPriority {
  id: StrategicPriorityId;
  label: string;
  description?: string;
  weight: number;          // volume-credit multiplier (1 = neutral)
  target?: number;         // Faculty target (activities per reporting period)
  activeFrom?: string;     // ISO date
  activeTo?: string;       // ISO date
  createdAt: string;
  updatedAt: string;
}

/* ---------- Guidance resources (v0.4.0 — touchstone §4a) ---------- */

export type ResourceKind =
  | 'guide'       // written guidance (inline body and/or link)
  | 'template'    // a document to download/copy
  | 'policy'      // institutional policy the submitter must know
  | 'tool'        // an interactive checklist / calculator / external tool
  | 'case_study'  // what good looks like
  | 'link';       // plain external signpost

/** Where and to whom a resource is shown. Empty/omitted field = matches
 *  everything; populated arrays intersect with the activity. All fields
 *  AND together. Kept flat and declarative so the FSE team can author
 *  targeting as data (CRUD UI in backlog §A0). */
export interface ResourceTargeting {
  stages?: Stage[];
  activityTypes?: ActivityTypeId[];
  audiences?: AudienceTypeId[];
  themes?: StrategicPriorityId[];
  supportRequested?: boolean;    // only when FSE support is (not) requested
  priorityAudienceOnly?: boolean;
}

/** One item of the value-exchange: a document, tool, policy or link
 *  delivered to the submitter at the right stage of the right kind of
 *  activity. The catalogue and its content to-dos live in
 *  docs/RESOURCE_PLAN.md; FSE-administrable as data. */
export interface Resource {
  id: string;
  title: string;
  summary: string;         // one-liner shown in the panel
  kind: ResourceKind;
  body?: string;           // inline guidance text (rendered in-panel)
  url?: string;            // external link — verify before Stage 2 (RESOURCE_PLAN R-links)
  targeting: ResourceTargeting;
  /** 'live' = usable content now; 'placeholder' = stub awaiting real
   *  content (rendered with a marker so gaps stay visible). */
  status: 'live' | 'placeholder';
  createdAt: string;
  updatedAt: string;
}

/* ---------- Structured evaluation (v3 — touchstone §6, review U3) ---------- */

/** How a question is answered. Kept deliberately small: scales and
 *  yes/no aggregate Faculty-wide; text and number serve the activity. */
export type EvaluationQuestionKind =
  | 'scale'    // 1–5 agreement/satisfaction — aggregates as an average
  | 'yes_no'   // aggregates as a percentage
  | 'number'   // a count the submitter reports
  | 'text';    // free reflection

export interface EvaluationQuestion {
  id: string;              // stable within its set / plan
  text: string;
  kind: EvaluationQuestionKind;
  hint?: string;
}

/** The Faculty's CORE evaluation questions — the set every activity is
 *  asked to answer so results aggregate Faculty-wide. Held as
 *  FSE-administrable, VERSIONED data (a collection behind the seam).
 *  The seeded set is a DRAFT pending the real Faculty core
 *  (RESOURCE_PLAN R-eval-core). */
export interface EvaluationCoreSet {
  id: string;
  name: string;
  version: string;         // bump on any question change; plans snapshot it
  status: 'draft' | 'adopted';
  questions: EvaluationQuestion[];
  createdAt: string;
  updatedAt: string;
}

/** The evaluation instrument for ONE activity, authored at Plan:
 *  the core set (snapshotted, so later edits to the collection never
 *  change an instrument someone already planned against) plus the
 *  submitter's own custom questions. Answered at Report & Evaluate. */
export interface EvaluationPlan {
  coreSetId: string;
  coreSetVersion: string;
  /** SNAPSHOT of the core questions as they stood when planned. */
  coreQuestions: EvaluationQuestion[];
  customQuestions: EvaluationQuestion[];
  notes?: string;          // approach notes (absorbs the old free-text field)
}

/** One answer against the planned instrument. `questionId` references
 *  a core or custom question in the activity's own EvaluationPlan.
 *  Answers are strings throughout; scale/number parse on aggregation. */
export interface EvaluationResponse {
  questionId: string;
  answer: string;
}

/* ---------- Collaboration pinboard (v3 — touchstone §5, review U7) ----------

   The discovery surface, redesigned 2026-07-05: activity RECORDS are
   visible only to their contributors (lead + anyone the lead explicitly
   adds) and the FSE team. The ONLY cross-staff surface is this
   pinboard of self-authored "requests for collaboration" — opt-in by
   construction (you post it because you want to be found), expiring,
   and admin-editable. Far lighter for the privacy notice than a
   browsable directory of records. */

export interface CollaborationRequest {
  id: string;
  title: string;
  description: string;      // what's planned / imagined, in the poster's words
  lookingFor?: string;      // the help sought — skills, roles, kit, partners
  postedBy: Person;         // self-authored: the poster chooses to be visible
  department?: DepartmentId;
  activityTypes?: ActivityTypeId[];
  audiences?: AudienceTypeId[];
  /** Optional link to the poster's own activity record. The LINK is
   *  public; the record behind it stays contributor-only. */
  activityId?: string;
  /** Posts expire off the board (visible to owner + FSE afterwards). */
  expiresAt: string;         // ISO date
  status: 'open' | 'filled' | 'withdrawn';
  createdAt: string;
  updatedAt: string;
}

/* ---------- Accreditation entities (schema now, logic later) ---------- */

export interface CompetencyCriterion {
  id: string;              // unique within the framework
  text: string;
  /** Optional mapping into the Faculty promotion criteria — powers the
   *  promotion-case evidence export later. */
  promotionCriteriaRef?: string;
}
export interface CompetencyLevel {
  id: string;
  label: string;           // e.g. Developing / Established / Leading
  criteria: CompetencyCriterion[];
}
export interface CompetencyDimension {
  id: string;
  label: string;           // e.g. Planning & design
  description?: string;
  levels: CompetencyLevel[];
}

/** A pluggable competency framework — imported as data (JSON/CSV) when
 *  the real Faculty/national framework is supplied. Versioned so claims
 *  stay pinned to the framework they were made against. */
export interface CompetencyFramework {
  id: string;
  name: string;
  version: string;
  source?: string;         // provenance note
  dimensions: CompetencyDimension[];
  createdAt: string;
  updatedAt: string;
}

export type EvidenceClaimState =
  | 'self_asserted'  // the person claims it
  | 'evidenced'      // linked to concrete activity evidence
  | 'verified';      // confirmed by a verifier (FSE role) — the currency
                     // of the capability axis and the promotion export

/** One claim: person × criterion × activity. The capability axis is
 *  computed from VERIFIED claims; the volume axis from activity records
 *  × strategic-priority weights. */
export interface EvidenceClaim {
  id: string;
  personEmail: string;
  frameworkId: string;
  criterionId: string;
  activityId: string;
  /** Which fields on the activity carry the evidence, e.g.
   *  'report.learningPoints' — lets the reflection prompts map to
   *  evidence without retrofitting. */
  fieldRefs?: string[];
  note?: string;
  state: EvidenceClaimState;
  verifier?: string;       // email of the verifier, once verified
  createdAt: string;
  updatedAt: string;
}

/* ---------- HE-BCI (HESA Table 5) return fields, v2 ---------- */

/** HE-BCI Table 5 event categories. Defaults are mapped per activity
 *  type in vocabularies.ts; a per-activity override is available. */
export type HebciCategory =
  | 'public_lecture' | 'performance_arts' | 'exhibition'
  | 'museum_education' | 'other';

/** Per-activity override of the type-level HE-BCI defaults. `eligible`
 *  encodes the knowledge-exchange test; activities whose PRIMARY purpose
 *  is WP/recruitment are excluded from Table 5 (give the reason). */
export interface HebciOverride {
  eligible?: boolean;
  category?: HebciCategory;
  exclusionReason?: string;
}

/* ---------- Stage-specific data blocks (→ JSONB at Stage 2) ---------- */

/** Scoping / Exploration — lightweight, capture intent. */
export interface ScopingBlock {
  aim: string;
  fundingLink?: string;         // linked grant/bid, if any
  partners?: string;            // free text; formal links live in partnerIds
  provisionalDate?: string;     // ISO date (loose) — firms up into plannedDate
  expectedAudience?: string;    // free text at this early stage
}

/** Plan — the formalised activity. */
export interface PlanBlock {
  objectives?: string;
  intendedOutcomes?: string;
  deliveryFormat?: string;      // in person / online / hybrid, format notes
  /** v3: the structured instrument (core snapshot + custom questions).
   *  The old free-text `evaluationApproach` migrates into its notes. */
  evaluationPlan?: EvaluationPlan;
  /** @deprecated v3 — kept so old data reads; new writes use
   *  evaluationPlan.notes. */
  evaluationApproach?: string;
  resourceRequest?: string;     // what's being asked of FSE (shown when support requested)
  /** Staff time spent PLANNING and preparing, in DAYS (1 day = 8 hours),
   *  across the team. Pairs with deliver.staffTimeDays — together they
   *  answer the touchstone question "how many hours were spent in
   *  planning and delivery?". Days (not hours) for HE-BCI consistency. */
  planningTimeDays?: number;
  // Compliance confirmations — required to progress but NOT independently blocking.
  healthSafetyConfirmed: boolean;
  riskAssessmentConfirmed: boolean;
  accessibilityConfirmed: boolean;
}

/** Deliver — what actually happened. For OUTPUT-type activities
 *  (creative works, written outputs, kit, grant applications,
 *  programme participation — see DELIVER mode on the type vocabulary)
 *  the same fields carry completed-output semantics: `eventDate` is
 *  the date completed/published/submitted, `venue` is "where it
 *  lives" (URL, repository, venue of display), and the audience
 *  figures asked for depend on the type. One shape, per-type field relevance — the form adapts,
 *  the engine's date logic is unchanged. */
export interface DeliverBlock {
  eventDate?: string;           // ISO datetime the activity WAS delivered /
                                //   the output was completed (actuals; the
                                //   forward-looking date is Activity.plannedDate)
  venue?: string;               // where it happened / where the output lives
  attendance?: number;          // people reached IN PERSON
  /** HE-BCI: whether the attendance figure is a count or an estimate
   *  (estimates are allowed for festivals/exhibitions). */
  attendanceBasis?: 'actual' | 'estimated';
  /** HE-BCI Table 5: academic staff time in DAYS (1 day = 8 hours). */
  staffTimeDays?: number;
  /** v6: people reached online, by broadcast or in print. Separate from
   *  attendance and never added to it. Blank = not recorded, not zero. */
  onlineReach?: number;
  /** v6: grant applications only, in pounds. Never counted as people. */
  amountRequested?: number;
  /** v6: a pre-v6 reach figure whose split is unknown. Counted nowhere.
   *  Cleared when the lead confirms it (engine: buildConfirmReach). */
  legacyReach?: number;
  adjustments?: string;         // changes from plan
  observations?: string;
  mediaLinks?: string;          // links to photos/coverage (not hosted here)
  /** v4: HEAT process checklist. Shown only when the activity is
   *  flagged HEAT-eligible. Tracks the ACTIVITY's admin steps — NOT
   *  learner data, which is collected via consent forms and lives in
   *  HEAT itself, never in this system. Surfaced to FSE as an
   *  outstanding-admin queue candidate (backlog). */
  heat?: HeatChecklist;
}

/** The HEAT (Higher Education Access Tracker) per-activity process
 *  checklist. Deliberately about paperwork status, not participants:
 *  were consent forms collected, has the data been uploaded to HEAT,
 *  and when. No PII. */
export interface HeatChecklist {
  consentFormsCollected: boolean;
  uploadedToHeat: boolean;
  uploadDate?: string;          // ISO date the upload to HEAT happened
}

/** Report & Evaluate — outcomes and reflection. */
export interface ReportBlock {
  /** v3: answers against the instrument planned at Plan (core snapshot
   *  + custom questions). Core answers aggregate Faculty-wide. */
  evaluationResponses?: EvaluationResponse[];
  quantMetrics?: string;        // headline numbers
  qualFeedback?: string;        // quotes, themes
  learningPoints?: string;
  followUps?: string;
  impactEvidence?: string;      // case-study material / evidence links
}

/* ---------- The Activity ---------- */

export interface Activity {
  id: string;
  title: string;

  /** Where in the lifecycle this record currently sits. */
  stage: Stage;
  /** Approval state at the current gate (mostly `not_required`). */
  approval: ApprovalState;
  /** Does this activity need FSE Engagement support? Drives the gates
   *  at Scoping/Plan. Set by the submitter. */
  supportRequested: boolean;
  supportDetails?: string;      // what support, in the submitter's words

  /** Cross-cutting taxonomy (controlled vocabularies + priority data). */
  department: DepartmentId;
  activityType: ActivityTypeId;
  audiences: AudienceTypeId[];
  /** Strategic priority ids (configurable data — see StrategicPriority).
   *  Field keeps its historical name. */
  themes: StrategicPriorityId[];
  /** Flags a priority / under-served audience — drives reporting. */
  priorityAudience: boolean;

  /** Everyone involved, each with a role. Exactly one `led` — see
   *  leadOf(). Replaces the v1 single `owner`. */
  contributors: Contributor[];
  /** Linked partner organisations (PartnerOrganisation ids). */
  partnerIds: string[];

  /** When the activity is planned to happen (ISO). Set/firmed at Plan;
   *  drives "upcoming" and Deliver auto-progress. The ACTUAL delivered
   *  date is deliver.eventDate. */
  plannedDate?: string;
  /** HE-BCI: free (false) vs chargeable (true). undefined = not yet
   *  recorded. A property of the event, known at Plan. */
  chargeable?: boolean;
  /** HE-BCI per-activity override of the type-level defaults. */
  hebci?: HebciOverride;
  /** v4: is this activity in scope for the HEAT (Higher Education
   *  Access Tracker) return? Drives the returns-readiness surfaces,
   *  the table filter and the Deliver-block process checklist. A
   *  per-activity flag (schools/WP outreach is the usual case);
   *  learner PII never enters this system. */
  heatEligible?: boolean;

  /** Stage-specific blocks. Present once the activity has reached them;
   *  a retrospective entry may fill several at once. */
  scoping?: ScopingBlock;
  plan?: PlanBlock;
  deliver?: DeliverBlock;
  report?: ReportBlock;

  /** Terminal metadata. */
  cancelReason?: string;        // set when stage === 'cancelled'
  closedAt?: string;            // set when stage === 'closed'

  /** v5: FSE verification — a status, NOT a blocking gate. A record can
   *  be closed (self-reported) with verified=false and still counts;
   *  verified records feed the statutory returns and carry the
   *  "verified" mark in the CV/promotion exports. Activities that used
   *  FSE support are verified on FSE sign-off; others can be verified
   *  after the fact from the back office. */
  verified?: boolean;
  verifiedAt?: string;
  verifiedBy?: string;          // email of the FSE verifier

  /** Provenance + history. */
  createdAt: string;
  updatedAt: string;
  audit: AuditEntry[];
  emails: SimulatedEmail[];
}

/** Filters accepted by the data layer's query method. */
export interface ActivityQuery {
  stages?: Stage[];
  departments?: DepartmentId[];
  activityTypes?: ActivityTypeId[];
  audiences?: AudienceTypeId[];
  themes?: StrategicPriorityId[];
  priorityOnly?: boolean;
  supportRequestedOnly?: boolean;
  /** v4: statutory-return readiness filters. */
  hebciEligibleOnly?: boolean;
  heatEligibleOnly?: boolean;
  /** v6: holds an earlier reach figure the lead has yet to confirm. */
  reachToConfirmOnly?: boolean;
  /** Activities this person contributes to in ANY role ("my activities"). */
  contributorEmail?: string;
  /** Activities this person LEADS. */
  leadEmail?: string;
  /** Activities linked to a partner organisation. */
  partnerId?: string;
  text?: string;                  // free text over title, people, partner mentions
  /** Activities whose stage is non-terminal (in-flight). */
  liveOnly?: boolean;
}
