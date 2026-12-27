/**
 * Live schematic of the enterprise, drawn from the participant view only.
 * Suppliers (left) feed the plant (centre), which serves the market segments
 * (right). Lines under construction appear as dashed bays filled to the
 * *reported* progress, never the true progress. An original illustration:
 * every shape is generated here from state.
 */
import type { CapstoneParticipantView, CapstonePublicConfig } from '@/engine/capstone/views';
import { money, pct } from '@/lib/format';

const W = 960;
const H = 440;

export function EnterpriseSchematic({ view, config }: { view: CapstoneParticipantView; config: CapstonePublicConfig }) {
  const c = view.core;
  const ent = config.enterprise;
  const cur = ent.currencySymbol;
  const last = c.history.at(-1);
  const util = last ? last.kpis.utilisation : 0;
  const lines = c.lines;
  const building = view.projects.filter((p) => p.status === 'active' || p.status === 'paused');
  const hall = building.find((p) => p.initiativeId === 'hall');
  const otherBuilds = building.filter((p) => p.initiativeId !== 'hall');
  const bays = lines + (hall ? 2 : 0);
  const sup = c.suppliers.map((s) => ({ ...s, name: ent.suppliers.find((x) => x.id === s.id)?.name ?? s.id }));
  const segs = ent.segments.map((g) => ({ id: g.id, name: g.name, share: last?.segments.find((x) => x.segmentId === g.id)?.playerShare ?? null }));
  const alloc = (id: string) => c.lastDecisions?.supply.allocation?.[id] ?? 0;
  const allocTotal = sup.reduce((a, s) => a + alloc(s.id), 0) || 1;

  const plant = { x: 330, y: 70, w: 300, h: 220 };
  const bayW = Math.min(44, (plant.w - 40) / Math.max(1, bays) - 8);
  const supY = (i: number) => 80 + i * (220 / Math.max(1, sup.length - 1 || 1));
  const segY = (i: number) => 90 + i * (200 / Math.max(1, segs.length - 1 || 1));

  const cash = c.balances.cash;
  const minCash = ent.finance.minimumCash;
  const revolverDrawn = -c.balances.revolver;
  const cashMax = Math.max(cash, minCash * 4, 1);
  const pools = Object.entries(c.pools) as [string, { headcount: number; engagement: number }][];
  const poolLabel: Record<string, string> = { operations: 'Ops', sales: 'Sales', rnd: 'R&D', support: 'Support' };

  const summary = [
    `${lines} production lines in service at ${pct(util)} utilisation.`,
    hall ? `Second assembly hall under construction, reported ${pct(hall.reportedProgress)} complete.` : '',
    ...otherBuilds.map((p) => `${p.name}: reported ${pct(p.reportedProgress)} complete.`),
    `Suppliers: ${sup.map((s) => `${s.name} relationship ${pct(s.relationship)}${s.disruptedLastPeriod ? ' (disrupted last quarter)' : ''}`).join('; ')}.`,
    last ? `Segment shares: ${segs.map((g) => `${g.name} ${pct(g.share ?? 0)}`).join('; ')}.` : 'No market results yet.',
    `Cash ${money(cash, cur)} against a minimum of ${money(minCash, cur)}${revolverDrawn > 1 ? `; revolver drawn ${money(revolverDrawn, cur)}` : ''}.`,
  ].filter(Boolean);

  return (
    <figure className="stack" style={{ gap: 8, margin: 0 }}>
      <svg className="cmd-schematic" viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="schem-t schem-d">
        <title id="schem-t">Enterprise schematic</title>
        <desc id="schem-d">{summary.join(' ')}</desc>
        <defs>
          <pattern id="schem-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--lab)" strokeWidth="1.4" opacity="0.55" />
          </pattern>
          <linearGradient id="schem-flow" x1="0" x2="1">
            <stop offset="0" stopColor="var(--lab)" stopOpacity="0.15" />
            <stop offset="1" stopColor="var(--lab)" stopOpacity="0.7" />
          </linearGradient>
        </defs>

        {/* column labels */}
        <text x={30} y={34} fontSize="11" letterSpacing="2" fill="var(--ink-3)">SUPPLY</text>
        <text x={plant.x} y={34} fontSize="11" letterSpacing="2" fill="var(--ink-3)">PLANT · {lines} LINES · {Math.round(util * 100)}% UTILISED</text>
        <text x={720} y={34} fontSize="11" letterSpacing="2" fill="var(--ink-3)">MARKET · OUR SHARE</text>

        {/* supply links */}
        {sup.map((s, i) => {
          const y = supY(i);
          const share = alloc(s.id) / allocTotal;
          return (
            <path key={`l-${s.id}`} d={`M 220 ${y} C 280 ${y}, 280 ${plant.y + plant.h / 2}, ${plant.x} ${plant.y + plant.h / 2}`} fill="none" stroke="url(#schem-flow)" strokeWidth={1 + share * 10} strokeDasharray={s.disruptedLastPeriod ? '6 5' : undefined} />
          );
        })}
        {/* market links */}
        {segs.map((g, i) => {
          const y = segY(i);
          return <path key={`m-${g.id}`} d={`M ${plant.x + plant.w} ${plant.y + plant.h / 2} C ${plant.x + plant.w + 50} ${plant.y + plant.h / 2}, 660 ${y}, 712 ${y}`} fill="none" stroke="url(#schem-flow)" strokeWidth={1 + (g.share ?? 0) * 14} />;
        })}

        {/* suppliers */}
        {sup.map((s, i) => {
          const y = supY(i);
          return (
            <g key={s.id} transform={`translate(30 ${y - 22})`}>
              <rect width="190" height="44" rx="6" fill="var(--paper-raised)" stroke={s.disruptedLastPeriod ? 'var(--warn)' : 'var(--rule-strong)'} />
              <text x="10" y="17" fontSize="12.5" fill="var(--ink)">{s.name}</text>
              <rect x="10" y="26" width="120" height="6" rx="3" fill="var(--paper-sunk)" stroke="var(--rule)" />
              <rect x="10" y="26" width={120 * s.relationship} height="6" rx="3" fill="var(--s3)" />
              <text x="138" y="33" fontSize="10.5" fill="var(--ink-2)">{s.disruptedLastPeriod ? '! late' : pct(s.onTimeRate)}</text>
            </g>
          );
        })}

        {/* plant */}
        <rect x={plant.x} y={plant.y} width={plant.w} height={plant.h} rx="10" fill="var(--paper-raised)" stroke="var(--lab)" strokeOpacity="0.6" />
        {Array.from({ length: bays }, (_, i) => {
          const x = plant.x + 20 + i * (bayW + 8);
          const y = plant.y + 24;
          const h = 110;
          const live = i < lines;
          const fill = live ? Math.min(1, util) : hall ? hall.reportedProgress : 0;
          return (
            <g key={i}>
              <rect x={x} y={y} width={bayW} height={h} rx="4" fill="var(--paper-sunk)" stroke={live ? 'var(--rule-strong)' : 'var(--lab)'} strokeDasharray={live ? undefined : '5 4'} />
              <rect x={x} y={y + h * (1 - fill)} width={bayW} height={h * fill} rx="4" fill={live ? 'var(--lab)' : 'url(#schem-hatch)'} opacity={live ? 0.75 : 1} />
              <text x={x + bayW / 2} y={y + h + 16} fontSize="10.5" textAnchor="middle" fill="var(--ink-3)">{live ? `L${i + 1}` : 'NEW'}</text>
            </g>
          );
        })}
        {/* workforce */}
        {pools.map(([k, p], i) => {
          const x = plant.x + 20 + i * 70;
          const y = plant.y + 172;
          return (
            <g key={k}>
              <text x={x} y={y} fontSize="10.5" fill="var(--ink-3)">{poolLabel[k] ?? k} · {p.headcount}</text>
              <rect x={x} y={y + 6} width="58" height="6" rx="3" fill="var(--paper-sunk)" stroke="var(--rule)" />
              <rect x={x} y={y + 6} width={58 * p.engagement} height="6" rx="3" fill={p.engagement < 0.55 ? 'var(--warn)' : 'var(--s1)'} />
            </g>
          );
        })}
        <text x={plant.x + 20} y={plant.y + plant.h - 12} fontSize="10" fill="var(--ink-3)">BARS: ENGAGEMENT BY WORKFORCE POOL</text>

        {/* segments */}
        {segs.map((g, i) => {
          const y = segY(i);
          return (
            <g key={g.id} transform={`translate(712 ${y - 22})`}>
              <rect width="220" height="44" rx="6" fill="var(--paper-raised)" stroke="var(--rule-strong)" />
              <text x="10" y="17" fontSize="12.5" fill="var(--ink)">{g.name}</text>
              <rect x="10" y="26" width="150" height="6" rx="3" fill="var(--paper-sunk)" stroke="var(--rule)" />
              <rect x="10" y="26" width={150 * Math.min(1, g.share ?? 0)} height="6" rx="3" fill="var(--s1)" />
              <text x="168" y="33" fontSize="10.5" fill="var(--ink-2)">{g.share === null ? '—' : pct(g.share)}</text>
            </g>
          );
        })}

        {/* initiatives under way */}
        <text x={30} y={340} fontSize="11" letterSpacing="2" fill="var(--ink-3)">INITIATIVES UNDER WAY (REPORTED PROGRESS)</text>
        {building.length === 0 ? <text x={30} y={364} fontSize="12" fill="var(--ink-2)">None. Capacity and capability change only through board-approved initiatives.</text> : null}
        {building.map((p, i) => {
          const x = 30 + (i % 3) * 300;
          const y = 352 + Math.floor(i / 3) * 34;
          return (
            <g key={p.id}>
              <text x={x} y={y + 10} fontSize="11.5" fill="var(--ink)">{p.name}{p.status === 'paused' ? ' (paused)' : ''}</text>
              <rect x={x} y={y + 16} width="200" height="6" rx="3" fill="var(--paper-sunk)" stroke="var(--rule)" />
              <rect x={x} y={y + 16} width={200 * p.reportedProgress} height="6" rx="3" fill="url(#schem-hatch)" stroke="var(--lab)" strokeWidth="0.6" />
              <text x={x + 208} y={y + 23} fontSize="10.5" fill="var(--ink-2)">{pct(p.reportedProgress)}</text>
            </g>
          );
        })}

        {/* cash reservoir */}
        <g transform={`translate(712 ${H - 74})`}>
          <text x="0" y="0" fontSize="11" letterSpacing="2" fill="var(--ink-3)">CASH</text>
          <rect x="0" y="10" width="220" height="14" rx="4" fill="var(--paper-sunk)" stroke="var(--rule-strong)" />
          <rect x="0" y="10" width={Math.max(0, Math.min(220, (220 * cash) / cashMax))} height="14" rx="4" fill={cash < minCash * 1.05 ? 'var(--crit)' : 'var(--good)'} opacity="0.85" />
          <line x1={(220 * minCash) / cashMax} x2={(220 * minCash) / cashMax} y1="6" y2="28" stroke="var(--ink)" strokeWidth="1.5" />
          <text x="0" y="44" fontSize="11" fill="var(--ink-2)">{money(cash, cur, { compact: true })} · floor {money(minCash, cur, { compact: true })}{revolverDrawn > 1 ? ` · revolver ${money(revolverDrawn, cur, { compact: true })}` : ''}</text>
        </g>
      </svg>
      <figcaption className="tiny muted">Drawn from the enterprise state you can see. Bays and bars under construction show what project teams report, not independently verified progress.</figcaption>
    </figure>
  );
}
