import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react';

/* ============================================================
   Toasts — the feedback layer (touchstone §4: the system should
   confirm what it did). Every transition raises one; destructive
   moves carry an Undo, which runs a COMPENSATING transition through
   the engine (it appends to the audit trail — it never rewrites
   history). Rendered into a polite aria-live region so screen-reader
   users hear the same confirmations sighted users see.
   ============================================================ */

export interface ToastOpts {
  tone?: 'default' | 'success' | 'warn';
  /** Optional Undo — a function that performs the compensating action.
   *  Present only where the engine has a real reverse transition. */
  undo?: () => void | Promise<void>;
  /** ms before auto-dismiss (longer when there's an Undo to catch). */
  duration?: number;
}
interface ToastItem extends ToastOpts { id: number; message: string; }

interface ToastApi { toast: (message: string, opts?: ToastOpts) => void; }
const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems(list => list.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((message: string, opts: ToastOpts = {}) => {
    const id = nextId.current++;
    setItems(list => [...list, { id, message, ...opts }]);
    const ms = opts.duration ?? (opts.undo ? 7000 : 3600);
    window.setTimeout(() => dismiss(id), ms);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toaster" role="status" aria-live="polite" aria-atomic="false">
        {items.map(t => (
          <div key={t.id} className={`toast toast--${t.tone ?? 'default'}`}>
            <span className="toast__msg">{t.message}</span>
            {t.undo && (
              <button
                type="button"
                className="toast__undo"
                onClick={async () => { dismiss(t.id); await t.undo!(); }}
              >Undo</button>
            )}
            <button type="button" className="toast__close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>✕</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/** Access the toaster. Safe no-op if used outside the provider (keeps
 *  isolated tests/render paths from throwing). */
export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  return ctx ?? { toast: () => {} };
}
