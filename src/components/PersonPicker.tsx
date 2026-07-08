import { useMemo, useState, useEffect } from 'react';
import type { Person, ContributorRole, Activity } from '../data/types';
import { CONTRIBUTOR_ROLES, contributorRoleLabel } from '../data/vocabularies';
import { SEED_PEOPLE } from '../data/seed';
import { frequentCollaborators, knownPeople, isManchesterEmail, nameFromEmail } from '../lib/collaborators';

/* ============================================================
   PersonPicker — add a colleague by @manchester.ac.uk address.

   The email is the stable identity key (the future Entra identity);
   the name prepopulates from the directory / past collaborators but
   stays EDITABLE, so a wrong or missing directory entry never blocks
   anyone. One-click chips offer the actor's frequent and recent
   collaborators, derived on the fly from their own records (no
   per-user store). Used on the create form and the record's people
   panel.
   ============================================================ */

export function PersonPicker({ items, myEmail, exclude, onAdd, addLabel = 'Add' }: {
  items: Activity[];
  myEmail: string;
  /** Emails already on the record — hidden from chips, rejected on add. */
  exclude: string[];
  onAdd: (person: Person, role: ContributorRole) => void | Promise<void>;
  addLabel?: string;
}) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [role, setRole] = useState<ContributorRole>('co_delivered');

  const directory = useMemo(() => knownPeople(items, myEmail, SEED_PEOPLE), [items, myEmail]);
  const frequent = useMemo(
    () => frequentCollaborators(items, myEmail).filter(p => !exclude.includes(p.email)),
    [items, myEmail, exclude],
  );

  // Prepopulate the name from the directory (or derive it from the
  // address) whenever the email changes — unless the user has edited
  // the name themselves.
  useEffect(() => {
    if (nameTouched) return;
    const known = directory.get(email.trim().toLowerCase());
    if (known) setName(known.name);
    else if (isManchesterEmail(email)) setName(nameFromEmail(email));
    else setName('');
  }, [email, directory, nameTouched]);

  const emailOk = isManchesterEmail(email);
  const duplicate = exclude.some(x => x.toLowerCase() === email.trim().toLowerCase());
  const canAdd = emailOk && !duplicate && name.trim().length > 1;

  function submit(person: Person, r: ContributorRole) {
    void onAdd(person, r);
    setEmail(''); setName(''); setNameTouched(false);
  }

  return (
    <div className="stack" style={{ gap: '0.5rem' }}>
      {frequent.length > 0 && (
        <div>
          <span className="form__hint">People you've worked with — one click adds them as <strong>{contributorRoleLabel(role)}</strong> (change the role below first if needed):</span>
          <div className="chips" style={{ marginTop: '0.25rem' }}>
            {frequent.map(p => (
              <button key={p.email} type="button" className="chip-toggle" title={`${p.email} — adds as ${contributorRoleLabel(role)}`}
                onClick={() => submit(p, role)}>
                + {p.name} · {contributorRoleLabel(role)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="cluster">
        <input
          className="input" style={{ maxWidth: '280px' }}
          placeholder="colleague@manchester.ac.uk"
          value={email}
          onChange={e => setEmail(e.target.value)}
          aria-label="Colleague's University email"
          aria-invalid={email.trim().length > 3 && !emailOk}
        />
        <input
          className="input" style={{ maxWidth: '220px' }}
          placeholder="Name"
          value={name}
          onChange={e => { setName(e.target.value); setNameTouched(true); }}
          aria-label="Colleague's name (editable)"
        />
        <select className="input" style={{ maxWidth: '170px' }} value={role} onChange={e => setRole(e.target.value as ContributorRole)} aria-label="Their role">
          {CONTRIBUTOR_ROLES.filter(r => r.id !== 'led').map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select>
        <button type="button" className="btn btn--ghost btn--sm" disabled={!canAdd}
          onClick={() => submit({ name: name.trim(), email: email.trim().toLowerCase() }, role)}>
          {addLabel}
        </button>
      </div>
      {email.trim().length > 3 && !emailOk && (
        <span className="form__hint" role="status">Use a @manchester.ac.uk address — it's how the record links to their identity when sign-on arrives.</span>
      )}
      {duplicate && <span className="form__hint" role="status">They're already on this activity.</span>}
    </div>
  );
}
