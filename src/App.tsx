import { Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect, useCallback } from 'react';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { useRole } from './context/RoleContext';
import { api, db } from './data/api';
import type { Activity, PartnerOrganisation, StrategicPriority, Resource, EvaluationCoreSet, CollaborationRequest, CompetencyFramework, EvidenceClaim } from './data/types';

import { MyActivities } from './routes/MyActivities';
import { NewActivity } from './routes/NewActivity';
import { ActivityDetail } from './routes/ActivityDetail';
import { Achievements } from './routes/Achievements';
import { AboutYourData } from './routes/AboutYourData';
import { Dashboard } from './routes/Dashboard';
import { AllActivities } from './routes/AllActivities';
import { Stats } from './routes/Stats';
import { Collaborate } from './routes/Collaborate';
import { Resources } from './routes/Resources';

/* Tiny shared store hook: loads activities plus the reference
   collections the UI reads (partners, priorities), exposes a refresh.
   Every route reads from here so a change anywhere updates everywhere.
   At Stage 2 this is the same, backed by Supabase + realtime if
   wanted. */
export type { Store } from './store';
export function useAppData() {
  const [items, setItems] = useState<Activity[] | null>(null);
  const [partners, setPartners] = useState<PartnerOrganisation[] | null>(null);
  const [priorities, setPriorities] = useState<StrategicPriority[] | null>(null);
  const [resources, setResources] = useState<Resource[] | null>(null);
  const [evalCores, setEvalCores] = useState<EvaluationCoreSet[] | null>(null);
  const [collabRequests, setCollabRequests] = useState<CollaborationRequest[] | null>(null);
  const [frameworks, setFrameworks] = useState<CompetencyFramework[] | null>(null);
  const [claims, setClaims] = useState<EvidenceClaim[] | null>(null);
  const refresh = useCallback(async () => {
    const [a, p, pr, rs, ec, cr, fw, cl] = await Promise.all([
      api.list(), db.partners.list(), db.priorities.list(), db.resources.list(),
      db.evalCores.list(), db.collabRequests.list(), db.frameworks.list(), db.claims.list(),
    ]);
    setItems(a); setPartners(p); setPriorities(pr); setResources(rs);
    setEvalCores(ec); setCollabRequests(cr); setFrameworks(fw); setClaims(cl);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { items, partners, priorities, resources, evalCores, collabRequests, frameworks, claims, refresh };
}

export function App() {
  const { role } = useRole();
  const store = useAppData();

  return (
    <ToastProvider>
    <Layout onReset={store.refresh}>
      <Routes>
        {/* Submitter space */}
        <Route path="/" element={<MyActivities store={store} />} />
        <Route path="/new" element={<NewActivity store={store} />} />
        <Route path="/achievements" element={<Achievements store={store} />} />
        <Route path="/about-your-data" element={<AboutYourData />} />
        <Route path="/activity/:id" element={<ActivityDetail store={store} />} />

        {/* Shared: the collaboration board (the discovery surface — §V) */}
        <Route path="/collaborate" element={<Collaborate store={store} />} />

        {/* FSE back office */}
        <Route path="/dashboard" element={<Dashboard store={store} />} />
        <Route path="/activities" element={<AllActivities store={store} />} />
        <Route path="/stats" element={<Stats store={store} />} />
        <Route path="/resources" element={<Resources store={store} />} />

        {/* Sensible default per role */}
        <Route path="*" element={<Navigate to={role === 'fse' ? '/dashboard' : '/'} replace />} />
      </Routes>
    </Layout>
    </ToastProvider>
  );
}
