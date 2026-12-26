import { useRef } from 'react';
import type { Stage } from '../data/types';
import { STAGE_META, STAGE_ORDER } from '../data/vocabularies';

/* The signature element: the lifecycle made visible. Reused compact on
   cards, full on the detail page, and — v0.7.0 — as the record page's
   TAB CONTROL (StageRailTabs), replacing the separate chip-tab row.
   Terminal states render distinctly rather than as "step 5 of 5".
   Every segment carries its stage's accessible text token. */

const segStyle = (stage: Stage) => ({
  ['--seg' as string]: STAGE_META[stage].token,
  ['--seg-tx' as string]: STAGE_META[stage].tx,
  ['--seg-soft' as string]: STAGE_META[stage].soft,
});

export function StageChip({ stage, solid = false }: { stage: Stage; solid?: boolean }) {
  const meta = STAGE_META[stage];
  return (
    <span className={`stage-chip${solid ? ' stage-chip--solid' : ''}`} data-stage={stage}>
      <span className="stage-chip__dot" aria-hidden />
      {meta.label}
    </span>
  );
}

/** The card's status, as a ribbon across its top right corner. */
export function StageRibbon({ stage }: { stage: Stage }) {
  return (
    <span className="ribbon" data-stage={stage}>{STAGE_META[stage].short}</span>
  );
}

export function StageRail({ stage, variant = 'compact' }: { stage: Stage; variant?: 'compact' | 'full' }) {
  // Cancelled is off the main track — show a dedicated segment.
  if (stage === 'cancelled') {
    return (
      <div className={`rail rail--${variant}`} role="img" aria-label="Cancelled before completion">
        <div className="rail__seg rail__seg--terminal" data-stage="cancelled" style={segStyle('cancelled')}>
          {variant === 'full' ? 'Cancelled' : '✕ Cancelled'}
        </div>
      </div>
    );
  }

  const currentIndex = STAGE_ORDER.indexOf(stage);
  return (
    <div className={`rail rail--${variant}`} role="img" aria-label={`Lifecycle stage: ${STAGE_META[stage].label}`}>
      {STAGE_ORDER.map((s, i) => {
        const meta = STAGE_META[s];
        const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo';
        return (
          <div
            key={s}
            className={`rail__seg rail__seg--${state}`}
            data-stage={s}
            style={segStyle(s)}
            title={meta.label}
          >
            {state === 'done' && <span className="rail__seg__tick" aria-hidden>✓</span>}
            {variant === 'full' ? meta.short : (state === 'current' ? meta.short : '')}
            {variant === 'compact' && state !== 'current' && <span className="sr-only">{meta.label}</span>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Interactive rail = tab control (v0.7.0) ----------
   Merges the old decorative rail + chip-tab row into one spine.
   Segments are role="tab" buttons: colour shows the RECORD's position,
   the outline shows the VIEWED tab, arrow keys move between reached
   stages, and stages ahead of the record are disabled. */
export function StageRailTabs({
  stage, active, reachable, onSelect,
}: {
  stage: Stage;                 // the record's current stage
  active: Stage;                // the stage tab being viewed
  reachable: Stage[];           // which stage tabs can be opened
  onSelect: (s: Stage) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  if (stage === 'cancelled') {
    return (
      <div className="rail rail--full" role="img" aria-label="Cancelled before completion">
        <div className="rail__seg rail__seg--terminal" data-stage="cancelled" style={segStyle('cancelled')}>Cancelled</div>
      </div>
    );
  }

  const currentIndex = STAGE_ORDER.indexOf(stage === 'closed' ? 'report' : stage);
  const openable = STAGE_ORDER.filter(s => reachable.includes(s));

  function onKey(e: React.KeyboardEvent, s: Stage) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = openable.indexOf(s);
    const next = openable[(idx + (e.key === 'ArrowRight' ? 1 : openable.length - 1)) % openable.length];
    onSelect(next);
    const btns = ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    btns?.forEach(b => { if (b.dataset.stage === next) b.focus(); });
  }

  return (
    <div className="rail rail--full rail--tabs" role="tablist" aria-label="Lifecycle stages" ref={ref}>
      {STAGE_ORDER.map((s, i) => {
        const meta = STAGE_META[s];
        const done = i < currentIndex || (stage === 'closed' && s === 'closed');
        const isCurrent = i === currentIndex && stage !== 'closed';
        const state = done ? 'done' : isCurrent ? 'current' : 'todo';
        const canOpen = reachable.includes(s);
        return (
          <button
            key={s}
            role="tab"
            data-stage={s}
            aria-selected={active === s}
            tabIndex={active === s ? 0 : -1}
            disabled={!canOpen}
            className={`rail__seg rail__seg--${state}${active === s ? ' rail__seg--viewing' : ''}`}
            style={segStyle(s)}
            onClick={() => canOpen && onSelect(s)}
            onKeyDown={e => onKey(e, s)}
          >
            {state === 'done' && <span className="rail__seg__tick" aria-hidden>✓</span>}
            {meta.short}
          </button>
        );
      })}
    </div>
  );
}
