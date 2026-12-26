import type {
  Activity, ActivityQuery, Stage, ApprovalState, AuditEntry, SimulatedEmail,
  PartnerOrganisation, StrategicPriority, CompetencyFramework, EvidenceClaim, Resource,
  EvaluationCoreSet, CollaborationRequest, DeliverBlock,
} from './types';
import { leadOf, isContributor, SCHEMA_VERSION, approvalForAuditAction } from './types';
import { STAGE_META, resolveHebci } from './vocabularies';
import {
  SEED_ACTIVITIES, SEED_PARTNERS, SEED_PRIORITIES, SEED_FRAMEWORKS, SEED_CLAIMS, SEED_RESOURCES,
  SEED_EVAL_CORES, SEED_COLLAB_REQUESTS,
} from './seed';
import { createSupabaseAdapter } from './supabaseAdapter';

/* ============================================================
   Data layer.

   The whole app talks to `db` — one seam, several collections:

     db.activities   the lifecycle records (with transition())
     db.partners     PartnerOrganisation (CRM core)
     db.priorities   StrategicPriority (configurable data)
     db.frameworks   CompetencyFramework (pluggable, imported later)
     db.claims       EvidenceClaim (person × criterion × activity)

   Today every collection is backed by LocalStorage (seeded, browser-
   persisted, zero backend). At Stage 2 the SAME interfaces are
   implemented against Supabase and swapped at the bottom of this file.
   Nothing in the UI changes. THIS IS THE SWAP POINT.

   `api` remains an alias for db.activities (the v1 name).
   ============================================================ */

/* ---------- Interfaces ---------- */

/** Plain CRUD for a reference collection. Becomes a Postgres table. */
export interface Collection<T extends { id: string }> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  create(t: T): Promise<T>;
  update(id: string, patch: Partial<T>): Promise<T>;
  remove(id: string): Promise<void>;
  reset(): Promise<void>;
}

/** The activities collection — CRUD plus the lifecycle-aware pieces. */
export interface DataSource extends Collection<Activity> {
  query(q: ActivityQuery): Promise<Activity[]>;
  /** Move stage and/or approval, appending an audit entry (and optional
   *  simulated emails) in one atomic write. Becomes a Postgres RPC. */
  transition(id: string, change: TransitionChange): Promise<Activity>;
}

export interface TransitionChange {
  toStage?: Stage;
  approval?: ApprovalState;
  action: string;             // audit action label
  by: string;                 // actor
  note?: string;
  emails?: SimulatedEmail[];  // simulated notifications to log on the record
  patch?: Partial<Activity>;  // any extra field changes applied at the same time
}

export interface Db {
  activities: DataSource;
  partners: Collection<PartnerOrganisation>;
  priorities: Collection<StrategicPriority>;
  frameworks: Collection<CompetencyFramework>;
  claims: Collection<EvidenceClaim>;
  resources: Collection<Resource>;   // guidance layer (v0.4.0, touchstone §4a)
  evalCores: Collection<EvaluationCoreSet>;         // v3 — the Faculty core question sets
  collabRequests: Collection<CollaborationRequest>; // v3 — the discovery pinboard
}

/* ---------- Shared pure helpers (used by any adapter) ---------- */

export function isTerminal(a: Activity): boolean {
  return a.stage === 'closed' || a.stage === 'cancelled';
}

export function activityMatchesQuery(a: Activity, q: ActivityQuery): boolean {
  if (q.liveOnly && isTerminal(a)) return false;
  if (q.stages?.length && !q.stages.includes(a.stage)) return false;
  if (q.departments?.length && !q.departments.includes(a.department)) return false;
  if (q.activityTypes?.length && !q.activityTypes.includes(a.activityType)) return false;
  if (q.audiences?.length && !q.audiences.some(x => a.audiences.includes(x))) return false;
  if (q.themes?.length && !q.themes.some(x => a.themes.includes(x))) return false;
  if (q.priorityOnly && !a.priorityAudience) return false;
  if (q.supportRequestedOnly && !a.supportRequested) return false;
  if (q.hebciEligibleOnly && !resolveHebci(a).eligible) return false;
  if (q.heatEligibleOnly && !a.heatEligible) return false;
  if (q.reachToConfirmOnly && a.deliver?.legacyReach === undefined) return false;
  if (q.contributorEmail && !isContributor(a, q.contributorEmail)) return false;
  if (q.leadEmail && leadOf(a).email !== q.leadEmail) return false;
  if (q.partnerId && !a.partnerIds.includes(q.partnerId)) return false;
  if (q.text) {
    const t = q.text.toLowerCase();
    const hit =
      a.title.toLowerCase().includes(t) ||
      a.contributors.some(c => c.person.name.toLowerCase().includes(t) || c.person.email.toLowerCase().includes(t)) ||
      (a.scoping?.partners ?? '').toLowerCase().includes(t);
    if (!hit) return false;
  }
  return true;
}

/* ---------- LocalStorage collection (generic) ---------- */

class LocalCollection<T extends { id: string }> implements Collection<T> {
  constructor(protected key: string, protected seed: T[]) {}

  protected load(): T[] {
    try {
      const raw = localStorage.getItem(this.key);
      if (raw) return JSON.parse(raw) as T[];
    } catch { /* fall through to seed */ }
    this.save(this.seed);
    return this.seed;
  }
  protected save(items: T[]) {
    try { localStorage.setItem(this.key, JSON.stringify(items)); } catch { /* ignore */ }
  }

  async list() { return this.load(); }
  async get(id: string) { return this.load().find(x => x.id === id); }
  async create(t: T) {
    const all = this.load();
    all.unshift(t);
    this.save(all);
    return t;
  }
  async update(id: string, patch: Partial<T>) {
    const all = this.load();
    const i = all.findIndex(x => x.id === id);
    if (i < 0) throw new Error(`${this.key}: ${id} not found`);
    all[i] = { ...all[i], ...patch, ...('updatedAt' in all[i] ? { updatedAt: new Date().toISOString() } : {}) };
    this.save(all);
    return all[i];
  }
  async remove(id: string) { this.save(this.load().filter(x => x.id !== id)); }
  async reset() { this.save(this.seed); }
}

/* ---------- Store versioning + chained migrations ---------- */

const ACT_KEY_V1 = 'engage.activities.v1';
const ACT_KEY_V2 = 'engage.activities.v2';
const ACT_KEY_V3 = 'engage.activities.v3';
const ACT_KEY_V4 = 'engage.activities.v4';
const ACT_KEY_V5 = 'engage.activities.v5';
const ACT_KEY = 'engage.activities.v6';
const RESOURCES_KEY = 'engage.resources.v1';
const META_KEY = 'engage.schemaVersion';

/** v1 → v2: owner → contributors[0] as 'led'; partnerIds added;
 *  plannedDate backfilled from the delivered date or the scoping
 *  provisional date; flat accreditationPoints dropped (replaced by the
 *  EvidenceClaim/CompetencyFramework entities). */
function migrateActivityV1(old: Record<string, unknown>): Activity {
  const { owner, accreditationPoints: _dropped, ...rest } = old as unknown as {
    owner?: { name: string; email: string; department?: Activity['department'] };
    accreditationPoints?: number;
  } & Activity;
  return {
    ...rest,
    contributors: rest.contributors ?? (owner ? [{ person: owner, role: 'led' as const }] : []),
    partnerIds: rest.partnerIds ?? [],
    plannedDate: rest.plannedDate ?? rest.deliver?.eventDate ?? rest.scoping?.provisionalDate,
  };
}

/** v2 → v3: backfill `approval` onto gate-relevant audit entries by
 *  matching the historical labels ONE LAST TIME — after this, metrics
 *  read the entry field directly and the labels are display text only. */
function migrateActivityV2(old: Activity): Activity {
  return { ...old, audit: old.audit.map(e => {
    const ap = e.approval ?? approvalForAuditAction(e.action);
    return ap ? { ...e, approval: ap } : e;
  }) };
}

/** v3 → v4: HEAT support is purely ADDITIVE (`heatEligible` on the
 *  activity, `heat` on the Deliver block — both optional). Old records
 *  read forward unchanged; the identity transform keeps the chain
 *  explicit and moves the store to the v4 key so the schema version is
 *  honest. */
function migrateActivityV3(old: Activity): Activity {
  return old;
}

/** v4 → v5: the verification reframe is ADDITIVE (`verified` /
 *  `verifiedAt` / `verifiedBy`). Existing CLOSED records were signed off
 *  under the old Gate 2, so treat them as verified to preserve meaning;
 *  everything else defaults to unverified/self-reported. */
function migrateActivityV4(old: Activity): Activity {
  if (old.stage === 'closed' && old.verified === undefined) {
    return { ...old, verified: true, verifiedAt: old.closedAt, verifiedBy: 'fse-engagement@manchester.ac.uk' };
  }
  return old;
}

/** v5 → v6: `actualReach` splits. Only what its form label made certain
 *  is moved; anything else is held in `legacyReach` for the lead:
 *    grant application            → amountRequested (the box said £)
 *    media, written, digital      → onlineReach, if no attendance is held
 *    equal to attendance (other types) → dropped, it said nothing more
 *    everything else              → flagged, attendance untouched */
export function migrateActivityV5(old: Activity): Activity {
  const { actualReach, ...deliver } = (old.deliver ?? {}) as DeliverBlock & { actualReach?: number };
  if (actualReach === undefined || actualReach === null) return old;
  const online = ['media', 'written_output', 'digital_online'].includes(old.activityType);
  const settled: Partial<DeliverBlock> =
    old.activityType === 'grant_application' ? { amountRequested: actualReach }
    : online && deliver.attendance === undefined ? { onlineReach: actualReach }
    : !online && deliver.attendance === actualReach ? {}
    : { legacyReach: actualReach };
  return { ...old, deliver: { ...deliver, ...settled } };
}

/** Two seeded guides described the old single figure. Refresh them only
 *  where the whole body is still exactly as shipped, so anything the
 *  FSE team has reworded in the guidance library is left alone. */
const OLD_REACH_GUIDANCE: Record<string, string> = {
  'res-attendance': 'Reach is wider than attendance: include online views and downstream audiences under \u201cactual reach\u201d, and leave it blank rather than guessing.',
  'res-nonevent-log': 'and use reach for its audience so far. Attendance can stay blank.',
};
function refreshReachGuidance() {
  const raw = localStorage.getItem(RESOURCES_KEY);
  if (!raw) return;
  const next = (JSON.parse(raw) as Resource[]).map(r => {
    const old = OLD_REACH_GUIDANCE[r.id];
    const seeded = SEED_RESOURCES.find(s => s.id === r.id);
    const asShipped = old && r.body?.endsWith(old)
      && seeded?.body?.startsWith(r.body.slice(0, -old.length));
    return asShipped ? { ...r, body: seeded!.body } : r;
  });
  localStorage.setItem(RESOURCES_KEY, JSON.stringify(next));
}

function runMigrations() {
  try {
    // v1 → v2 (owner → contributors, plannedDate backfill, points dropped)
    const v1 = localStorage.getItem(ACT_KEY_V1);
    if (v1 && !localStorage.getItem(ACT_KEY_V2) && !localStorage.getItem(ACT_KEY)) {
      const migrated = (JSON.parse(v1) as Record<string, unknown>[]).map(migrateActivityV1);
      localStorage.setItem(ACT_KEY_V2, JSON.stringify(migrated));
      localStorage.removeItem(ACT_KEY_V1);
    }
    // v2 → v3 (approval backfilled onto audit entries)
    const v2 = localStorage.getItem(ACT_KEY_V2);
    if (v2 && !localStorage.getItem(ACT_KEY_V3) && !localStorage.getItem(ACT_KEY)) {
      const migrated = (JSON.parse(v2) as Activity[]).map(migrateActivityV2);
      localStorage.setItem(ACT_KEY_V3, JSON.stringify(migrated));
      localStorage.removeItem(ACT_KEY_V2);
    }
    // v3 → v4 (HEAT fields — additive)
    const v3 = localStorage.getItem(ACT_KEY_V3);
    if (v3 && !localStorage.getItem(ACT_KEY_V4) && !localStorage.getItem(ACT_KEY)) {
      const migrated = (JSON.parse(v3) as Activity[]).map(migrateActivityV3);
      localStorage.setItem(ACT_KEY_V4, JSON.stringify(migrated));
      localStorage.removeItem(ACT_KEY_V3);
    }
    // v4 → v5 (verification — additive; closed records become verified)
    const v4 = localStorage.getItem(ACT_KEY_V4);
    if (v4 && !localStorage.getItem(ACT_KEY_V5) && !localStorage.getItem(ACT_KEY)) {
      const migrated = (JSON.parse(v4) as Activity[]).map(migrateActivityV4);
      localStorage.setItem(ACT_KEY_V5, JSON.stringify(migrated));
      localStorage.removeItem(ACT_KEY_V4);
    }
    // v5 → v6 (reach split into in person and online)
    const v5 = localStorage.getItem(ACT_KEY_V5);
    if (v5 && !localStorage.getItem(ACT_KEY)) {
      const migrated = (JSON.parse(v5) as Activity[]).map(migrateActivityV5);
      localStorage.setItem(ACT_KEY, JSON.stringify(migrated));
      localStorage.removeItem(ACT_KEY_V5);
      refreshReachGuidance();
    }
    localStorage.setItem(META_KEY, String(SCHEMA_VERSION));
  } catch { /* a broken store falls back to seed on load */ }
}

/* ---------- LocalStorage activities adapter ---------- */

class LocalActivities extends LocalCollection<Activity> implements DataSource {
  constructor() { super(ACT_KEY, SEED_ACTIVITIES); }

  async query(q: ActivityQuery) { return this.load().filter(a => activityMatchesQuery(a, q)); }

  /** Creation writes its own audit entry so provenance can't be
   *  malformed by a caller. Pass audit: [] from the UI. */
  async create(a: Activity) {
    const withAudit: Activity = a.audit.length > 0 ? a : {
      ...a,
      audit: [{
        at: a.createdAt,
        by: leadOf(a).email,
        action: `Created activity at ${STAGE_META[a.stage].label}`,
        toStage: a.stage,
      }],
    };
    return super.create(withAudit);
  }

  async transition(id: string, change: TransitionChange) {
    const all = this.load();
    const i = all.findIndex(a => a.id === id);
    if (i < 0) throw new Error(`Activity ${id} not found`);
    const cur = all[i];
    const now = new Date().toISOString();
    const entry: AuditEntry = {
      at: now, by: change.by, action: change.action, note: change.note,
      fromStage: cur.stage,
      toStage: change.toStage ?? cur.stage,
      // v3: gate-relevant transitions record the approval state they
      // set. Non-gate transitions (reminders, contributor edits) leave
      // it off — metrics look for the state changes, not the noise.
      ...(change.approval !== undefined ? { approval: change.approval } : {}),
    };
    all[i] = {
      ...cur,
      ...(change.patch ?? {}),
      stage: change.toStage ?? cur.stage,
      approval: change.approval ?? cur.approval,
      updatedAt: now,
      audit: [...cur.audit, entry],
      emails: change.emails ? [...cur.emails, ...change.emails] : cur.emails,
      ...(change.toStage === 'closed' ? { closedAt: now } : {}),
    };
    this.save(all);
    return all[i];
  }
}

/* ---------- Adapter selection ----------
   Local by default (the self-contained prototype). Set
   VITE_DATA_SOURCE=supabase (+ Supabase env vars) to swap the
   activities source for the real backend later — see
   supabaseAdapter.ts (at Stage 2 the whole Db is implemented there).
   No UI changes. */

runMigrations();

export const db: Db = {
  activities:
    import.meta.env.VITE_DATA_SOURCE === 'supabase'
      ? createSupabaseAdapter()
      : new LocalActivities(),
  partners: new LocalCollection<PartnerOrganisation>('engage.partners.v1', SEED_PARTNERS),
  priorities: new LocalCollection<StrategicPriority>('engage.priorities.v1', SEED_PRIORITIES),
  frameworks: new LocalCollection<CompetencyFramework>('engage.frameworks.v1', SEED_FRAMEWORKS),
  claims: new LocalCollection<EvidenceClaim>('engage.claims.v1', SEED_CLAIMS),
  resources: new LocalCollection<Resource>(RESOURCES_KEY, SEED_RESOURCES),
  evalCores: new LocalCollection<EvaluationCoreSet>('engage.evalcores.v1', SEED_EVAL_CORES),
  collabRequests: new LocalCollection<CollaborationRequest>('engage.collab.v1', SEED_COLLAB_REQUESTS),
};

/** v1 alias — the activities collection. Existing imports keep working. */
export const api: DataSource = db.activities;
