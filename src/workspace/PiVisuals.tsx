'use client';
import { useState } from 'react';
import type { PiParticipantView, PiPublicConfig } from '@/engine/views';
import { TableToggle } from '@/components/charts';
import { num } from '@/lib/format';

// ---------------------------------------------------------------------------
// Gantt: what has happened (solid) and what the team's own numbers imply (outline)
// ---------------------------------------------------------------------------

export function Gantt({ config, view }: { config: PiPublicConfig; view: PiParticipantView }) {
  const [hover, setHover] = useState<string | null>(null);
  const cpm = view.network;
  const nowWeek = view.week;
  const baseGoLive = view.baseline.goLiveWeek;
  const rows = config.activities.map((a) => {
    const st = view.activities[a.id];
    const node = cpm?.nodes[a.id];
    const actualStart = st.startWeek;
    const actualEnd = st.status === 'complete' ? st.finishWeek : st.status === 'in-progress' ? nowWeek : undefined;
    const fcStart = st.status === 'complete' ? undefined : node ? Math.max(node.es, nowWeek) : undefined;
    const fcEnd = st.status === 'complete' ? undefined : node?.ef;
    return { a, st, node, actualStart, actualEnd, fcStart, fcEnd, critical: Boolean(node?.critical) };
  });
  const maxWeek = Math.max(baseGoLive + 4, view.baseline.finishWeek, ...rows.map((r) => r.fcEnd ?? r.actualEnd ?? 0), nowWeek) + 1;
  const X = (w: number) => `${(w / maxWeek) * 100}%`;
  const W = (a: number, b: number) => `${(Math.max(0.25, b - a) / maxWeek) * 100}%`;
  const ticks: number[] = [];
  const step = maxWeek > 60 ? 8 : 4;
  for (let w = 0; w <= maxWeek; w += step) ticks.push(w);
  const critical = cpm?.criticalPath ?? [];
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="row-between small" style={{ marginBottom: 8 }}>
        <span className="ink2">
          {critical.length ? (
            <>
              Critical path on reported progress: <b className="mono">{critical.map((id) => config.activities.find((a) => a.id === id)?.code ?? id).join(' → ')}</b> · forecast finish week <b className="num">{num(cpm?.finish)}</b>
            </>
          ) : (
            'All scheduled work is complete.'
          )}
        </span>
        <span className="row tiny muted" aria-hidden="true">
          <span className="row" style={{ gap: 4 }}>
            <span style={{ display: 'inline-block', width: 18, height: 8, background: 'var(--ink-3)', borderRadius: 2 }} /> Actual
          </span>
          <span className="row" style={{ gap: 4 }}>
            <span style={{ display: 'inline-block', width: 18, height: 8, border: '1.5px solid var(--ink-3)', borderRadius: 2 }} /> Forecast
          </span>
          <span className="row" style={{ gap: 4 }}>
            <span style={{ display: 'inline-block', width: 18, height: 8, border: '2px solid var(--lab)', borderRadius: 2 }} /> Critical
          </span>
        </span>
      </figcaption>
      <div className="gantt" role="img" aria-label={`Schedule of ${rows.length} activities. Current week ${nowWeek}; approved go-live week ${baseGoLive}. Use the table below for values.`}>
        <div className="gantt-axis" aria-hidden="true">
          <div />
          <div style={{ position: 'relative', height: 18 }}>
            {ticks.map((t) => (
              <span key={t} className="tiny muted num" style={{ position: 'absolute', left: X(t), transform: 'translateX(-50%)' }}>
                {t === 0 ? 'wk 0' : t}
              </span>
            ))}
          </div>
        </div>
        {rows.map((r) => (
          <div key={r.a.id} className="gantt-row" onPointerEnter={() => setHover(r.a.id)} onPointerLeave={() => setHover(null)} data-hover={hover === r.a.id || undefined}>
            <div className="gantt-label small">
              <span className="mono muted">{r.a.code}</span> {r.a.name}
              {r.critical && r.st.status !== 'complete' ? <span className="tiny" style={{ color: 'var(--lab)', fontWeight: 600 }}> · critical</span> : null}
            </div>
            <div className="gantt-track" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t} className="gantt-grid" style={{ left: X(t) }} />
              ))}
              {r.actualStart !== undefined && r.actualEnd !== undefined ? <span className="gantt-bar gantt-actual" style={{ left: X(r.actualStart), width: W(r.actualStart, r.actualEnd) }} /> : null}
              {r.fcStart !== undefined && r.fcEnd !== undefined ? <span className={`gantt-bar gantt-forecast ${r.critical ? 'gantt-critical' : ''}`} style={{ left: X(r.fcStart), width: W(r.fcStart, r.fcEnd) }} /> : null}
              {hover === r.a.id ? (
                <span className="chart-tooltip" style={{ left: X(Math.min(maxWeek * 0.7, r.fcEnd ?? r.actualEnd ?? nowWeek)), top: -4 }}>
                  <b>
                    {r.a.code} {r.a.name}
                  </b>
                  <br />
                  {r.st.status === 'complete' ? `Complete: weeks ${r.st.startWeek}–${r.st.finishWeek}` : r.st.status === 'in-progress' ? `In progress since week ${r.st.startWeek}; reported ${Math.round(r.st.reportedPct * 100)}% complete` : 'Not started'}
                  {r.node && r.st.status !== 'complete' ? (
                    <>
                      <br />
                      Forecast weeks {num(Math.max(r.node.es, nowWeek))}–{num(r.node.ef)} · total float {num(r.node.totalFloat, 1)} wk
                    </>
                  ) : null}
                  {r.st.waitingForSignOff ? (
                    <>
                      <br />
                      Waiting for clinical safety sign-off
                    </>
                  ) : null}
                </span>
              ) : null}
            </div>
          </div>
        ))}
        <div className="gantt-markers" aria-hidden="true">
          <div />
          <div style={{ position: 'relative' }}>
            <span className="gantt-marker gantt-now" style={{ left: X(nowWeek) }}>
              <span>Now · wk {nowWeek}</span>
            </span>
            <span className="gantt-marker gantt-target" style={{ left: X(baseGoLive) }}>
              <span>Approved go-live · wk {baseGoLive}</span>
            </span>
          </div>
        </div>
      </div>
      <TableToggle
        caption="Activity schedule"
        head={['Activity', 'Status', 'Reported complete', 'Start', 'Finish / forecast', 'Total float (wk)', 'Critical']}
        rows={rows.map((r) => [
          `${r.a.code} ${r.a.name}`,
          r.st.status === 'complete' ? 'Complete' : r.st.status === 'in-progress' ? 'In progress' : 'Not started',
          `${Math.round(r.st.reportedPct * 100)}%`,
          r.st.startWeek !== undefined ? `wk ${r.st.startWeek}` : r.fcStart !== undefined ? `wk ${num(r.fcStart)} (fc)` : '—',
          r.st.finishWeek !== undefined ? `wk ${r.st.finishWeek}` : r.fcEnd !== undefined ? `wk ${num(r.fcEnd)} (fc)` : '—',
          r.node ? num(r.node.totalFloat, 1) : '—',
          r.critical && r.st.status !== 'complete' ? 'Yes' : 'No',
        ])}
      />
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Stakeholder map: power (vertical) against interest (horizontal).
// Position is public knowledge; support and trust are what you have observed.
// ---------------------------------------------------------------------------

function stance(support: number) {
  if (support >= 0.25) return { word: 'Supportive', icon: '▲' };
  if (support <= -0.15) return { word: 'Opposed', icon: '▼' };
  return { word: 'Neutral', icon: '●' };
}

export function StakeholderMap({ config, view }: { config: PiPublicConfig; view: PiParticipantView }) {
  const [hover, setHover] = useState<string | null>(null);
  const W = 560;
  const H = 360;
  const m = { l: 44, r: 16, t: 16, b: 36 };
  const x = (v: number) => m.l + (W - m.l - m.r) * v;
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - v);
  return (
    <figure style={{ margin: 0 }}>
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-labelledby="sk-title sk-desc" style={{ display: 'block', maxWidth: W }}>
          <title id="sk-title">Stakeholder power and interest</title>
          <desc id="sk-desc">Each stakeholder is placed by power and interest. The symbol shows observed stance: triangle up supportive, circle neutral, triangle down opposed.</desc>
          <line x1={x(0.5)} x2={x(0.5)} y1={y(0)} y2={y(1)} stroke="var(--rule)" />
          <line x1={x(0)} x2={x(1)} y1={y(0.5)} y2={y(0.5)} stroke="var(--rule)" />
          <rect x={x(0)} y={y(1)} width={x(1) - x(0)} height={y(0) - y(1)} fill="none" stroke="var(--rule-strong)" />
          {[
            ['Keep satisfied', 0.02, 0.97],
            ['Manage closely', 0.52, 0.97],
            ['Monitor', 0.02, 0.47],
            ['Keep informed', 0.52, 0.47],
          ].map(([t, a, b]) => (
            <text key={t as string} x={x(a as number) + 4} y={y(b as number) + 12} fontSize="11" fill="var(--ink-3)">
              {t}
            </text>
          ))}
          <text x={x(0.5)} y={H - 6} fontSize="11" textAnchor="middle" fill="var(--ink-2)">
            Interest →
          </text>
          <text x={12} y={y(0.5)} fontSize="11" textAnchor="middle" fill="var(--ink-2)" transform={`rotate(-90 12 ${y(0.5)})`}>
            Power →
          </text>
          {config.stakeholders.map((k) => {
            const sv = view.stakeholders[k.id];
            const s = stance(sv.support);
            const cx = x(k.interest);
            const cy = y(k.power);
            const right = k.interest < 0.75;
            return (
              <g key={k.id} onPointerEnter={() => setHover(k.id)} onPointerLeave={() => setHover(null)} style={{ cursor: 'default' }}>
                <circle cx={cx} cy={cy} r={16} fill="transparent" />
                {s.icon === '▲' ? (
                  <path d={`M${cx},${cy - 7} L${cx + 7},${cy + 5} L${cx - 7},${cy + 5} Z`} fill="var(--s1)" stroke="var(--paper-raised)" strokeWidth={2} />
                ) : s.icon === '▼' ? (
                  <path d={`M${cx},${cy + 7} L${cx + 7},${cy - 5} L${cx - 7},${cy - 5} Z`} fill="var(--s2)" stroke="var(--paper-raised)" strokeWidth={2} />
                ) : (
                  <circle cx={cx} cy={cy} r={6} fill="var(--ink-3)" stroke="var(--paper-raised)" strokeWidth={2} />
                )}
                {sv.blocking ? <circle cx={cx} cy={cy} r={11} fill="none" stroke="var(--crit)" strokeWidth={1.5} strokeDasharray="3 2" /> : null}
                <text x={right ? cx + 12 : cx - 12} y={cy + 4} fontSize="12" textAnchor={right ? 'start' : 'end'} fill="var(--ink)">
                  {k.name.split(' ').slice(-1)[0]}
                  {sv.blocking ? ' (blocking)' : ''}
                </text>
              </g>
            );
          })}
        </svg>
        {hover
          ? (() => {
              const k = config.stakeholders.find((z) => z.id === hover)!;
              const sv = view.stakeholders[k.id];
              return (
                <div className="chart-tooltip" style={{ left: `${Math.min(70, k.interest * 100)}%`, top: `${(1 - k.power) * 80}%` }}>
                  <b>{k.name}</b> · {k.role}
                  <br />
                  {stance(sv.support).icon} {stance(sv.support).word} (support {sv.support.toFixed(1)}) · trust {sv.trust.toFixed(1)}
                  {sv.blocking ? (
                    <>
                      <br />✕ Currently blocking
                    </>
                  ) : null}
                </div>
              );
            })()
          : null}
      </div>
      <TableToggle
        caption="Stakeholders"
        head={['Stakeholder', 'Role', 'Power', 'Interest', 'Stance', 'Support (−1 to 1)', 'Trust (0 to 1)', 'Blocking']}
        rows={config.stakeholders.map((k) => {
          const sv = view.stakeholders[k.id];
          return [k.name, k.role, k.power.toFixed(2), k.interest.toFixed(2), stance(sv.support).word, sv.support.toFixed(1), sv.trust.toFixed(1), sv.blocking ? 'Yes' : 'No'];
        })}
      />
    </figure>
  );
}

export { stance };
