'use client';
import { LAB_LABEL } from '@/engine/labs';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createDemo, demoAdapter, demoData, type DemoSession } from '@/workspace/adapters';
import { loadDemo, saveDemo, clearDemo } from '@/workspace/demoStore';
import { CoreWorkspace } from '@/workspace/CoreWorkspace';
import { PiWorkspace } from '@/workspace/PiWorkspace';
import type { CoreWorkspaceData, PiWorkspaceData } from '@/workspace/types';
import type { Difficulty } from '@/engine/kernel/types';
import { DIFFICULTY_LABEL, DIFFICULTY_NOTE } from '@/lib/format';

const DIFFS: Difficulty[] = ['foundation', 'intermediate', 'advanced', 'executive'];

export function DemoClient({ scenarioKey, title, lab, defaultDifficulty, signedIn }: { scenarioKey: string; title: string; lab: 'core' | 'pi'; defaultDifficulty: Difficulty; signedIn: boolean }) {
  const [demo, setDemo] = useState<DemoSession | null>(null);
  const [saved, setSaved] = useState<DemoSession | null>(null);
  const [ready, setReady] = useState(false);
  const [difficulty, setDifficulty] = useState<Difficulty>(defaultDifficulty);
  const [seed, setSeed] = useState<number>(() => 1 + Math.floor(Math.random() * 99999));
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setSaved(loadDemo(scenarioKey));
    setReady(true);
  }, [scenarioKey]);

  const adapter = useMemo(
    () =>
      demo
        ? demoAdapter(demo, (d) => {
            saveDemo(d);
          })
        : null,
    [demo],
  );

  const start = (d: DemoSession) => {
    saveDemo(d);
    setDemo(d);
    setVersion((v) => v + 1);
    window.scrollTo({ top: 0 });
  };

  if (demo && adapter) {
    const data = demoData(demo);
    return (
      <>
        <div className="demo-banner" role="note">
          <div className="wrap-wide row-between">
            <span>
              <b>Demonstration.</b> The engine runs in your browser and nothing is saved to an account; closing this tab discards the run. {signedIn ? 'Start a saved practice run from your dashboard to keep your work.' : 'Create an account to keep runs and get an assessed debrief.'}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                clearDemo(scenarioKey);
                setDemo(null);
                setSaved(null);
              }}
            >
              Start over
            </button>
          </div>
        </div>
        {lab === 'core' ? <CoreWorkspace key={version} initial={data as CoreWorkspaceData} adapter={adapter} /> : <PiWorkspace key={version} initial={data as PiWorkspaceData} adapter={adapter} />}
      </>
    );
  }

  return (
    <div className={`lab-${lab}`}>
      <div className="wrap" style={{ paddingTop: 48, paddingBottom: 64 }}>
        <div className="stack-lg" style={{ maxWidth: 720 }}>
          <div className="stack">
            <span className="kicker">Demonstration · PRAXIS {LAB_LABEL[lab]}</span>
            <h1>{title}</h1>
            <p className="measure">This is the full engine running in your browser, with the same rules as a saved run. Nothing is stored on our servers and there is no assessed record. Choose a difficulty and begin.</p>
          </div>
          {ready && saved ? (
            <div className="notice notice-info row-between">
              <span>
                You have a demonstration in progress in this tab ({DIFFICULTY_LABEL[saved.difficulty]}, {saved.state.period} of {saved.state.totalPeriods} periods).
              </span>
              <span className="row">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => start(saved)}>
                  Resume
                </button>
                {saved.state.status !== 'active' ? (
                  <Link className="btn btn-sm" href={`/demo/${scenarioKey}/debrief`}>
                    Open its debrief
                  </Link>
                ) : null}
              </span>
            </div>
          ) : null}
          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label">Difficulty</legend>
            <div className="grid-2" style={{ gap: 10 }}>
              {DIFFS.map((d) => (
                <label key={d} className="choice">
                  <input type="radio" name="difficulty" checked={difficulty === d} onChange={() => setDifficulty(d)} />
                  <span className="small">
                    <b>{DIFFICULTY_LABEL[d]}</b>
                    <br />
                    <span className="muted">{DIFFICULTY_NOTE[d]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="seed">World seed</label>
            <input id="seed" className="input num" type="number" min={1} max={2147483647} value={seed} onChange={(e) => setSeed(Math.max(1, Math.round(Number(e.target.value) || 1)))} />
            <span className="hint">The same seed and decisions always produce the same results.</span>
          </div>
          <div className="row">
            <button type="button" className="btn btn-lab btn-lg" onClick={() => start(createDemo(scenarioKey, difficulty, seed))}>
              Begin the demonstration
            </button>
            <Link className="btn btn-ghost" href={`/scenarios/${scenarioKey}`}>
              Read the scenario first
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
