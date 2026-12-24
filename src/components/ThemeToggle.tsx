'use client';
import { useEffect, useState } from 'react';

type Mode = 'dark' | 'light';

/** Per-viewer theme preference: the command (dark) identity is the default; light is an opt-in briefing theme for projectors and print. */
export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>('dark');
  useEffect(() => {
    try {
      const m = localStorage.getItem('praxis-theme');
      if (m === 'light') setMode(m);
    } catch {}
  }, []);
  const apply = (m: Mode) => {
    setMode(m);
    const root = document.documentElement;
    if (m === 'dark') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', m);
    try {
      if (m === 'dark') localStorage.removeItem('praxis-theme');
      else localStorage.setItem('praxis-theme', m);
    } catch {}
  };
  return (
    <fieldset className="row" style={{ border: 0, padding: 0, margin: 0, gap: 6 }}>
      <legend className="sr-only">Colour theme</legend>
      {(['dark', 'light'] as Mode[]).map((m) => (
        <button key={m} type="button" className="btn btn-sm btn-ghost" aria-pressed={mode === m} onClick={() => apply(m)} style={mode === m ? { background: 'var(--paper-sunk)' } : undefined}>
          {m === 'light' ? 'Light' : 'Dark'}
        </button>
      ))}
    </fieldset>
  );
}

/** Applied before first paint so a stored preference does not flash. */
export const themeBootScript = `try{var m=localStorage.getItem('praxis-theme');if(m==='light')document.documentElement.setAttribute('data-theme',m)}catch(e){}`;
