import { useState, useEffect, useCallback } from 'react';

/* Small persisted settings store. Right now just the configurable
   evaluation-reminder window (a default, not a hard rule). Persisted so
   it survives refresh like everything else in the prototype. */

const KEY = 'engage.settings.v1';
interface Settings { evalWindow: number; }
const DEFAULTS: Settings = { evalWindow: 14 };

function load(): Settings {
  try { const raw = localStorage.getItem(KEY); if (raw) return { ...DEFAULTS, ...JSON.parse(raw) }; } catch { /* ignore */ }
  return DEFAULTS;
}

export function useSettings() {
  const [s, setS] = useState<Settings>(load);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }, [s]);
  const setEvalWindow = useCallback((n: number) => setS(prev => ({ ...prev, evalWindow: n })), []);
  return { evalWindow: s.evalWindow, setEvalWindow };
}
