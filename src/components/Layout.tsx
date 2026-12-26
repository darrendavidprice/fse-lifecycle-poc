import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { db } from '../data/api';
import { useToast } from './Toast';
import { useRole, type Role } from '../context/RoleContext';

/* App shell. Nav links change with role: a Submitter sees their own
   space; FSE Back Office sees the operational views. The role switcher
   stands in for SSO — later, sign-in + a role claim decide this. */

export function Layout({ children, onReset }: { children: ReactNode; onReset: () => Promise<void> }) {
  const { role, setRole } = useRole();
  const loc = useLocation();
  const nav = useNavigate();

  const { toast } = useToast();

  // The bar wraps to two lines at some widths, so what sticks beneath it
  // follows its real height rather than the --nav-h minimum.
  const bar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => document.documentElement.style.setProperty('--nav-live', `${el.offsetHeight}px`);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  async function resetDemo() {
    if (!window.confirm('Reset ALL demo data back to the seed? This covers activities, partners, priorities, frameworks, claims, guidance, evaluation questions and the collaboration board.')) return;
    await Promise.all([
      db.activities.reset(), db.partners.reset(), db.priorities.reset(),
      db.frameworks.reset(), db.claims.reset(), db.resources.reset(),
      db.evalCores.reset(), db.collabRequests.reset(),
    ]);
    await onReset();
    nav('/dashboard');   // the page open now may show a record that has gone
    toast('Demo data reset', { tone: 'success' });
  }

  /** Switching role also lands you on that role's summary page —
   *  FSE arrives at Needs action, a submitter at My activities —
   *  mirroring what signing in as that identity will do at Stage 2. */
  function switchRole(r: Role) {
    if (r === role) return;
    setRole(r);
    nav(r === 'fse' ? '/dashboard' : '/');
  }

  const submitterLinks = [
    { to: '/', label: 'My activities', end: true },
    { to: '/new', label: 'Log an activity' },
    { to: '/collaborate', label: 'Collaboration board' },
    { to: '/achievements', label: 'My achievements' },
  ];
  const fseLinks = [
    { to: '/dashboard', label: 'Needs action' },
    { to: '/activities', label: 'All activities' },
    { to: '/stats', label: 'Statistics' },
    { to: '/resources', label: 'Guidance library' },
    { to: '/collaborate', label: 'Collaboration board' },
  ];
  const links = role === 'fse' ? fseLinks : submitterLinks;

  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="nav" ref={bar}>
        <div className="container nav__inner">
          <Link to={role === 'fse' ? '/dashboard' : '/'} className="brand">
            <span className="brand__mark" aria-hidden>E</span>
            <span>Engagement Lifecycle</span>
            <span className="brand__sub">FSE</span>
          </Link>

          <nav className="nav__links" aria-label="Primary">
            {links.map(l => (
              <NavLink
                key={l.to}
                to={l.to}
                end={('end' in l && l.end) as boolean | undefined}
                className="nav__link"
              >
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="nav__right">
            <div className="roleswitch" role="group" aria-label="Switch role (stands in for sign-in)">
              <button
                className={`roleswitch__btn${role === 'submitter' ? ' roleswitch__btn--active' : ''}`}
                onClick={() => switchRole('submitter')}
                aria-pressed={role === 'submitter'}
              >
                <span className="roleswitch__dot" aria-hidden />Staff view
              </button>
              <button
                className={`roleswitch__btn${role === 'fse' ? ' roleswitch__btn--active' : ''}`}
                onClick={() => switchRole('fse')}
                aria-pressed={role === 'fse'}
              >
                <span className="roleswitch__dot" aria-hidden />FSE back office
              </button>
            </div>
          </div>
        </div>
      </header>

      <main id="main" key={loc.pathname}>
        {children}
      </main>

      <footer className="foot">
        <div className="container">
          <span>Engagement Lifecycle · Stage 1 prototype · v{__APP_VERSION__} ({__BUILD_DATE__}) · <Link to="/about-your-data">About your data</Link></span>
          <span className="muted">Prototype with illustrative data — nothing here is a real record.
            {role === 'fse' && <> <button className="btn btn--ghost btn--sm" onClick={() => void resetDemo()} title="Restore the illustrative seed data">Reset demo data</button></>}
          </span>
        </div>
      </footer>
    </>
  );
}
