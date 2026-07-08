import type { Activity, Person } from '../data/types';

/* ============================================================
   Collaborator suggestions — pure derivations, no storage.

   "Frequent or recent collaborators" are DERIVED from the actor's own
   activity records every time (people who appear as contributors on
   activities the actor also contributes to), not kept as a separate
   per-user store. That keeps them recomputable, avoids a new
   personal-data store to govern, and survives the Stage 2 move
   unchanged (the same derivation runs over the person's own records
   under RLS).
   ============================================================ */

/** Everyone who appears as a contributor on activities THIS person
 *  contributes to, ranked by how often you've worked together and how
 *  recently. The person themself is excluded. */
export function frequentCollaborators(items: Activity[], myEmail: string, limit = 6): Person[] {
  const scored = new Map<string, { person: Person; count: number; lastAt: number }>();
  for (const a of items) {
    if (!a.contributors.some(c => c.person.email === myEmail)) continue;
    const at = new Date(a.updatedAt).getTime();
    for (const c of a.contributors) {
      if (c.person.email === myEmail) continue;
      const cur = scored.get(c.person.email);
      if (cur) { cur.count++; cur.lastAt = Math.max(cur.lastAt, at); }
      else scored.set(c.person.email, { person: c.person, count: 1, lastAt: at });
    }
  }
  return [...scored.values()]
    .sort((x, y) => y.count - x.count || y.lastAt - x.lastAt)
    .slice(0, limit)
    .map(s => s.person);
}

/** A best-effort directory for name prepopulation: seeds + everyone
 *  ever named on the actor's own records. Replaced by an Entra people
 *  search at Stage 2. */
export function knownPeople(items: Activity[], myEmail: string, directory: Person[]): Map<string, Person> {
  const map = new Map<string, Person>();
  for (const p of directory) map.set(p.email.toLowerCase(), p);
  for (const a of items) {
    if (!a.contributors.some(c => c.person.email === myEmail)) continue;
    for (const c of a.contributors) map.set(c.person.email.toLowerCase(), c.person);
  }
  return map;
}

/** Is this a well-formed @manchester.ac.uk address? */
export function isManchesterEmail(email: string): boolean {
  return /^[a-z0-9][a-z0-9._'+-]*@manchester\.ac\.uk$/i.test(email.trim());
}

/** "jane.o'brien-smith@manchester.ac.uk" → "Jane O'Brien-Smith" — the
 *  editable prepopulation when the address isn't in the directory. */
export function nameFromEmail(email: string): string {
  const local = email.trim().split('@')[0] ?? '';
  return local
    .split(/[._]+/)
    .filter(Boolean)
    .map(part => part
      .split('-').map(cap).join('-')
      .split("'").map(cap).join("'"))
    .join(' ');
}
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
