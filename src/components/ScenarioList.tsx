import Link from 'next/link';
import { demoAllowed, type CatalogueEntry } from '@/engine/registry';
import { posterFor } from '@/lib/media';
import { StartRun } from './StartRun';
import { DIFFICULTY_LABEL } from '@/lib/format';

export function ScenarioList({ entries, signedIn, available = true }: { entries: CatalogueEntry[]; signedIn: boolean; available?: boolean }) {
  return (
    <ul className="scenario-list">
      {entries.map((e) => (
        <li key={e.meta.id} className={`lab-${e.lab}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={posterFor(e.meta.visual.image)} alt="" loading="lazy" decoding="async" width={640} height={360} />
          <div className="stack" style={{ gap: 10 }}>
            <div className="stack" style={{ gap: 2 }}>
              <span className="tiny muted">
                {e.meta.industry} · {e.meta.country} · {e.meta.periodsLabel} · about {Math.round(e.meta.estimatedMinutes / 10) * 10} minutes · default {DIFFICULTY_LABEL[e.meta.defaultDifficulty]}
              </span>
              <h3>
                <Link href={`/scenarios/${e.meta.id}`}>{e.meta.title}</Link>
              </h3>
              <p className="ink2">{e.meta.subtitle}</p>
            </div>
            <p className="small">{e.meta.summary}</p>
            <StartRun scenarioKey={e.meta.id} defaultDifficulty={e.meta.defaultDifficulty} signedIn={signedIn} available={available} demo={demoAllowed(e)} lab={e.lab} />
          </div>
        </li>
      ))}
    </ul>
  );
}
