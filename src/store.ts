import type { Activity, PartnerOrganisation, StrategicPriority, Resource, EvaluationCoreSet, CollaborationRequest, CompetencyFramework, EvidenceClaim } from './data/types';

/** The shared data store passed to routes (see useAppData in App).
 *  Activities plus the reference collections the UI reads. */
export interface Store {
  items: Activity[] | null;
  partners: PartnerOrganisation[] | null;
  priorities: StrategicPriority[] | null;
  resources: Resource[] | null;
  evalCores: EvaluationCoreSet[] | null;
  collabRequests: CollaborationRequest[] | null;
  frameworks: CompetencyFramework[] | null;
  claims: EvidenceClaim[] | null;
  refresh: () => Promise<void>;
}
