import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

/** The bordered frame around a data table. While the table fits, its
 *  header sticks below the navigation bar; when it is wider than the
 *  frame, the frame scrolls sideways instead (see .table-wrap). */
export function TableWrap({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const wrap = ref.current;
    const table = wrap?.querySelector('table');
    if (!wrap || !table) return;
    const measure = () => setFits(table.offsetWidth <= wrap.clientWidth);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(wrap); seen.observe(table);
    return () => seen.disconnect();
  }, []);
  return <div ref={ref} className={`table-wrap${fits ? ' table-wrap--fits' : ''}`}>{children}</div>;
}
