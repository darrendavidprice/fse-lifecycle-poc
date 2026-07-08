import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import type { Person } from '../data/types';
import { DEMO_SUBMITTER } from '../data/seed';
import { FSE_TEAM_EMAIL } from '../lifecycle/engine';

/* ============================================================
   Role context.

   Stage 1 fakes identity with a nav switcher. Two roles:
     • submitter    — a member of staff logging their own activities
     • fse           — FSE Back Office (approve, review, report)

   `actor` is what gets written into the audit trail. At Stage 2 this
   whole module is replaced by the Microsoft Entra SSO session + a role
   claim; the rest of the app keeps calling useRole() unchanged.
   ============================================================ */

export type Role = 'submitter' | 'fse';

interface RoleCtx {
  role: Role;
  setRole: (r: Role) => void;
  /** The person acting — used for ownership + audit `by`. */
  actor: Person;
  isFSE: boolean;
}

const FSE_ACTOR: Person = { name: 'FSE Engagement', email: FSE_TEAM_EMAIL, department: 'fse_faculty' };

const Ctx = createContext<RoleCtx | null>(null);

export function RoleProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<Role>('submitter');
  const setRole = useCallback((r: Role) => setRoleState(r), []);
  const actor = role === 'fse' ? FSE_ACTOR : DEMO_SUBMITTER;
  return (
    <Ctx.Provider value={{ role, setRole, actor, isFSE: role === 'fse' }}>
      {children}
    </Ctx.Provider>
  );
}

export function useRole(): RoleCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useRole must be used within RoleProvider');
  return v;
}

/** The submitter the prototype "is" (their My activities view). */
export const CURRENT_SUBMITTER = DEMO_SUBMITTER;
