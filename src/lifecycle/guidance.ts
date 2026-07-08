import type { Activity, Resource, Stage } from '../data/types';

/* ============================================================
   Guidance targeting — pure matcher between a Resource's declared
   targeting and an activity at a stage. Sibling of engine.ts /
   metrics.ts (rules / derivations / guidance). The matcher is the
   contract the future FSE resource-CRUD authors against: flat,
   declarative, AND-of-fields, empty-means-all.
   ============================================================ */

/** The slice of an activity the matcher reads — an Activity satisfies
 *  it, and so does a create-form draft, which is how guidance can be
 *  previewed at creation time before any record exists. */
export type GuidanceContext = Pick<Activity,
  'activityType' | 'audiences' | 'themes' | 'supportRequested' | 'priorityAudience'>;

export function resourceMatches(r: Resource, a: GuidanceContext, stage: Stage): boolean {
  const t = r.targeting;
  if (t.stages?.length && !t.stages.includes(stage)) return false;
  if (t.activityTypes?.length && !t.activityTypes.includes(a.activityType)) return false;
  if (t.audiences?.length && !t.audiences.some(x => a.audiences.includes(x))) return false;
  if (t.themes?.length && !t.themes.some(x => a.themes.includes(x))) return false;
  if (t.supportRequested !== undefined && a.supportRequested !== t.supportRequested) return false;
  if (t.priorityAudienceOnly && !a.priorityAudience) return false;
  return true;
}

const KIND_ORDER: Record<Resource['kind'], number> = {
  guide: 0, template: 1, tool: 2, policy: 3, case_study: 4, link: 5,
};

/** The resources to show for this activity at this stage: live content
 *  first, then by kind (guidance before signposts), stable by title. */
export function resourcesFor(resources: Resource[], a: GuidanceContext, stage: Stage): Resource[] {
  return resources
    .filter(r => resourceMatches(r, a, stage))
    .sort((x, y) =>
      Number(y.status === 'live') - Number(x.status === 'live')
      || KIND_ORDER[x.kind] - KIND_ORDER[y.kind]
      || x.title.localeCompare(y.title, 'en-GB'));
}
