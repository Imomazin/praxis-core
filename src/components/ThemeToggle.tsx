'use client';
import { useEffect, useState } from 'react';

type Mode = 'system' | 'light' | 'dark';

/** Per-viewer theme preference (a convenience only; stored in localStorage). */
export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>('system');
  useEffect(() => {
    try {
      const m = localStorage.getItem('praxis-theme');
      if (m === 'light' || m === 'dark') setMode(m);
    } catch {}
  }, []);
  const apply = (m: Mode) => {
    setMode(m);
    const root = document.documentElement;
    if (m === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', m);
    try {
      if (m === 'system') localStorage.removeItem('praxis-theme');
      else localStorage.setItem('praxis-theme', m);
    } catch {}
  };
  return (
    <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
      <legend className="sr-only">Colour theme</legend>
      {(['system', 'light', 'dark'] as Mode[]).map((m) => (
        <button key={m} type="button" className="btn btn-sm btn-ghost" aria-pressed={mode === m} onClick={() => apply(m)} style={mode === m ? { background: 'var(--paper-sunk)' } : undefined}>
          {m === 'system' ? 'Auto' : m === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </fieldset>
  );
}

/** Applied before first paint so a stored preference does not flash. */
export const themeBootScript = `try{var m=localStorage.getItem('praxis-theme');if(m==='light'||m==='dark')document.documentElement.setAttribute('data-theme',m)}catch(e){}`;
