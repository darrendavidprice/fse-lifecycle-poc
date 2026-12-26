import type {
  Activity, StrategicPriority, CompetencyFramework, EvidenceClaim,
} from '../data/types';
import { isContributor, contributorRoleOf, leadOf } from '../data/types';
import { isVerified } from './engine';
import { reachOf, sumReach, type ReachTotals } from './metrics';

/* ============================================================
   Achievements — a DERIVED, recomputable picture of one person's
   engagement. Nothing here is hand-kept: it rebuilds from the
   activity records, the strategic-priority weights, the competency
   framework and the verified evidence claims, keyed by the person's
   identity (email now, Entra OID at Stage 2). That is deliberate —
   at Supabase this becomes a per-user view/RPC, so the numbers can
   never drift from the records.

   PLACEHOLDER STATUS: the tiers, weights, goal thresholds and the
   framework itself are illustrative and await Faculty sign-off
   (backlog §A0). The SHAPE is what we're testing with the team.

   Three axes:
     • VOLUME     — activity count × strategic-priority weight
     • COMPETENCY — verified claims mapped onto framework dimensions
     • GOALS      — milestone "white whale" behaviours the Faculty
                    most wants to grow (target audiences, PE grants,
                    leading, collaborating, evaluating, end-to-end…)
   ============================================================ */

export interface VolumeSummary {
  activities: number;
  led: number;
  verified: number;
  reach: ReachTotals;      // in person and online, never combined
  priorityActivities: number;
  weightedScore: number;   // Σ (priority weight) over the person's activities
  tier: { label: string; index: number; next?: string; toNext?: number };
}

export interface CompetencySummary {
  dimensionId: string;
  label: string;
  verifiedClaims: number;
  selfAssertedClaims: number;
  highestLevel?: string;   // label of the highest level with a verified claim
}

export type GoalCategory = 'reach' | 'leadership' | 'funding' | 'collaboration' | 'quality' | 'completion';

export interface Goal {
  id: string;
  label: string;
  description: string;
  category: GoalCategory;
  icon: string;            // emoji marker (placeholder visual)
  current: number;
  target: number;
  done: boolean;
}

export interface AchievementSet {
  personEmail: string;
  volume: VolumeSummary;
  competencies: CompetencySummary[];
  goals: Goal[];
  goalsComplete: number;
}

/* Illustrative volume tiers (placeholder — await Faculty sign-off). */
const TIERS = ['Getting started', 'Contributor', 'Established', 'Leading', 'Faculty exemplar'];
const TIER_THRESHOLDS = [0, 3, 8, 16, 30];   // weighted-score thresholds

function tierFor(score: number): VolumeSummary['tier'] {
  let index = 0;
  for (let i = 0; i < TIER_THRESHOLDS.length; i++) if (score >= TIER_THRESHOLDS[i]) index = i;
  const next = index < TIERS.length - 1 ? TIERS[index + 1] : undefined;
  const toNext = next ? Math.max(0, Math.round((TIER_THRESHOLDS[index + 1] - score) * 10) / 10) : undefined;
  return { label: TIERS[index], index, next, toNext };
}

/** Activities the person contributes to (any role). */
export function myActivities(email: string, activities: Activity[]): Activity[] {
  return activities.filter(a => isContributor(a, email) && a.stage !== 'cancelled');
}

export function computeAchievements(
  email: string,
  activities: Activity[],
  priorities: StrategicPriority[],
  framework: CompetencyFramework | undefined,
  claims: EvidenceClaim[],
  opts?: { collabAuthored?: boolean },
): AchievementSet {
  const mine = myActivities(email, activities);
  const weightOf = (id: string) => priorities.find(p => p.id === id)?.weight ?? 1;

  // ---- Volume ----
  const weightedScore = mine.reduce((sum, a) => {
    const w = a.themes.length ? Math.max(...a.themes.map(weightOf)) : 1;
    return sum + w;
  }, 0);
  const led = mine.filter(a => contributorRoleOf(a, email) === 'led').length;
  const verified = mine.filter(isVerified).length;
  const reach = sumReach(mine);
  const priorityActivities = mine.filter(a => a.priorityAudience).length;
  const volume: VolumeSummary = {
    activities: mine.length, led, verified, reach, priorityActivities,
    weightedScore: Math.round(weightedScore * 10) / 10,
    tier: tierFor(weightedScore),
  };

  // ---- Competencies (verified claims mapped onto framework dimensions) ----
  const mineClaims = claims.filter(c => c.personEmail === email);
  const competencies: CompetencySummary[] = (framework?.dimensions ?? []).map(dim => {
    const dimClaims = mineClaims.filter(c => c.criterionId.startsWith(dim.id + '.'));
    const verifiedClaims = dimClaims.filter(c => c.state === 'verified');
    // Highest level with a verified claim (criterion ids are dim.level.n)
    let highestLevel: string | undefined;
    for (const level of dim.levels) {
      if (verifiedClaims.some(c => c.criterionId.startsWith(`${dim.id}.${level.id}.`))) highestLevel = level.label;
    }
    return {
      dimensionId: dim.id, label: dim.label,
      verifiedClaims: verifiedClaims.length,
      selfAssertedClaims: dimClaims.filter(c => c.state !== 'verified').length,
      highestLevel,
    };
  });

  // ---- Milestone "white whale" goals ----
  const distinctAudiences = new Set(mine.flatMap(a => a.audiences)).size;
  const distinctTypes = new Set(mine.map(a => a.activityType)).size;
  const evaluatedCount = mine.filter(a => (a.report?.evaluationResponses?.length ?? 0) > 0).length;
  const grantCount = mine.filter(a => a.activityType === 'grant_application').length;
  const endToEnd = mine.filter(a => a.stage === 'closed').length;   // reached a closed record
  const collaboratedOn = mine.filter(a => leadOf(a).email !== email).length; // named on others' records
  const goalDefs: Omit<Goal, 'done'>[] = [
    { id: 'reach-priority', label: 'Reach a priority audience', description: 'Deliver an activity for one of the Faculty’s priority or under-served audiences.', category: 'reach', icon: '🎯', current: priorityActivities, target: 1 },
    { id: 'breadth-audiences', label: 'Broaden your reach', description: 'Engage three different kinds of audience.', category: 'reach', icon: '🌍', current: distinctAudiences, target: 3 },
    { id: 'lead-initiative', label: 'Lead an initiative', description: 'Be the accountable lead on three activities.', category: 'leadership', icon: '🧭', current: led, target: 3 },
    { id: 'pe-grant', label: 'Go for funding', description: 'Submit a public-engagement grant application.', category: 'funding', icon: '💷', current: grantCount, target: 1 },
    { id: 'collaborate', label: 'Sign up to collaborate', description: 'Join a colleague’s activity as a contributor.', category: 'collaboration', icon: '🤝', current: collaboratedOn + (opts?.collabAuthored ? 1 : 0), target: 1 },
    { id: 'evaluate', label: 'Evaluate what you did', description: 'Complete the core evaluation on an activity.', category: 'quality', icon: '📊', current: evaluatedCount, target: 1 },
    { id: 'end-to-end', label: 'Complete a full record', description: 'Take an activity all the way from idea to a closed record.', category: 'completion', icon: '✅', current: endToEnd, target: 1 },
    { id: 'verified', label: 'Get a record verified', description: 'Have the FSE team verify one of your records for statutory reporting.', category: 'quality', icon: '🏅', current: verified, target: 1 },
    { id: 'breadth-types', label: 'Try new formats', description: 'Record three different types of engagement (event, output, workshop…).', category: 'completion', icon: '🎨', current: distinctTypes, target: 3 },
  ];
  const goals: Goal[] = goalDefs.map(g => ({ ...g, done: g.current >= g.target }));

  return {
    personEmail: email, volume, competencies, goals,
    goalsComplete: goals.filter(g => g.done).length,
  };
}

/** "380 in person and 860 online". Leaves out anything not recorded. */
function reachPhrase(r: { inPerson?: number; online?: number }): string {
  return [r.inPerson ? `${r.inPerson.toLocaleString('en-GB')} in person` : '', r.online ? `${r.online.toLocaleString('en-GB')} online` : '']
    .filter(Boolean).join(' and ');
}

/** The one-page CV summary (the §4a carrot) — plain markdown built
 *  entirely from the verified/self-reported record. Verified items are
 *  marked; nothing here needs the competency framework to be signed off. */
export function buildCvSummary(email: string, name: string, ach: AchievementSet, activities: Activity[]): string {
  const mine = myActivities(email, activities);
  const closed = mine.filter(a => a.stage === 'closed');
  const line = (a: Activity) => {
    const when = (a.deliver?.eventDate ?? a.plannedDate ?? a.createdAt).slice(0, 7);
    const role = contributorRoleOf(a, email);
    const roleLabel = role === 'led' ? 'Lead' : role === 'co_delivered' ? 'Co-delivered' : role === 'evaluated' ? 'Evaluator' : role === 'mentored' ? 'Mentor' : 'Contributor';
    const reach = reachPhrase(reachOf(a));
    const mark = isVerified(a) ? ' [verified]' : ' [self-reported]';
    return `- **${a.title}** (${when}) — ${roleLabel}${reach ? `, reached ${reach}` : ''}${mark}`;
  };
  const totals = reachPhrase(ach.volume.reach);
  const lines: string[] = [];
  lines.push(`# Public & civic engagement — ${name}`);
  lines.push('');
  lines.push(`_Generated from the FSE Engage record. Verified items have been confirmed by the FSE Engagement team; self-reported items are the record-holder’s own account._`);
  lines.push('');
  lines.push(`**Summary:** ${ach.volume.activities} engagement activities (${ach.volume.led} led, ${ach.volume.verified} verified)${totals ? `, reaching ${totals}` : ''}. Achievement tier: ${ach.volume.tier.label}.`);
  lines.push('');
  if (closed.length) {
    lines.push('## Completed activities');
    closed.sort((x, y) => (y.deliver?.eventDate ?? y.createdAt).localeCompare(x.deliver?.eventDate ?? x.createdAt));
    closed.forEach(a => lines.push(line(a)));
    lines.push('');
  }
  const verifiedComp = ach.competencies.filter(c => c.verifiedClaims > 0);
  if (verifiedComp.length) {
    lines.push('## Verified competencies');
    verifiedComp.forEach(c => lines.push(`- **${c.label}**${c.highestLevel ? ` — ${c.highestLevel}` : ''} (${c.verifiedClaims} verified)`));
    lines.push('');
  }
  const done = ach.goals.filter(g => g.done);
  if (done.length) {
    lines.push('## Milestones');
    done.forEach(g => lines.push(`- ${g.icon} ${g.label}`));
  }
  return lines.join('\n');
}
