import type { DataSource } from './api';

/* ============================================================
   Supabase adapter — STAGE 2 placeholder.

   The whole point of the DataSource seam is that going live is a swap,
   not a rewrite. At Stage 2 this file implements the same interfaces
   (the whole Db — activities plus the reference collections) against
   Supabase (Postgres + Auth + Storage), selected by
   VITE_DATA_SOURCE=supabase. The UI never changes.

   Sketch of the mapping (see docs/MIGRATION for the full version):
     • `activities` table: scalar columns for title/stage/approval/
       department/activity_type/support_requested/priority_audience,
       Postgres text[] for audiences/themes, JSONB for the scoping/plan/
       deliver/report blocks, and a JSONB or child table for audit+emails.
     • enum types: stage, approval_state.
     • `transition()` becomes a SECURITY DEFINER RPC that updates the row
       AND appends the audit entry in one transaction, so history can't
       be bypassed.
     • RLS: submitters read/write their own; FSE role reads/writes all.
     • Auth: Microsoft Entra SSO restricted to the @manchester tenant;
       an `fse_engagement` role claim gates the dashboard.
   ============================================================ */

export function createSupabaseAdapter(): DataSource {
  throw new Error(
    'Supabase adapter is a Stage 2 placeholder. Run with the default local ' +
    'data source (unset VITE_DATA_SOURCE) for the prototype.',
  );
}
