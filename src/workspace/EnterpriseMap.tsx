'use client';
/**
 * Enterprise map: the period's physical and financial flows drawn from the
 * engine record (no illustrative numbers). Edge width encodes volume; motion
 * along an edge shows direction and stops under prefers-reduced-motion.
 */
import type { PeriodRecord } from '@/engine/core/types';
import type { CorePublicConfig } from '@/engine/views';
import { compact, money, pct } from '@/lib/format';

interface Node {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  lines: string[];
  tone?: 'warn' | 'crit';
}

export function EnterpriseMap({ record, config }: { record: PeriodRecord; config: CorePublicConfig }) {
  const cur = config.currencySymbol;
  const W = 880;
  const H = 400;
  const ops = record.operations;
  const mts = config.archetype === 'make_to_stock';
  const sub = config.archetype === 'subscription';
  const sold = record.kpis.unitsSold;
  const demand = record.kpis.demand;
  const unitWord = mts ? 'units' : sub ? 'customers' : 'engagements';

  const supplyNodes: Node[] = record.supply.map((s, i) => {
    const name = config.suppliers.find((x) => x.id === s.id)?.name ?? s.id;
    return {
      id: `sup-${s.id}`,
      x: 16,
      y: 26 + i * (Math.min(110, 300 / Math.max(1, record.supply.length))),
      w: 170,
      h: 78,
      title: name.length > 24 ? `${name.slice(0, 23)}…` : name,
      lines: [`Delivered ${compact(s.delivered)} of ${compact(s.ordered)}`, `${cur}${s.price.toFixed(s.price < 100 ? 2 : 0)} per unit`],
      tone: s.disrupted ? 'crit' : undefined,
    };
  });
  const opsNode: Node = {
    id: 'ops',
    x: 300,
    y: 70,
    w: 210,
    h: 150,
    title: mts ? 'Production' : sub ? 'Platform and support' : 'Delivery',
    lines: mts
      ? [`Made ${compact(ops.production)} of ${compact(ops.effectiveCapacity)} capacity`, `OEE ${pct(ops.oee)} · utilisation ${pct(record.kpis.utilisation)}`, `Defect rate ${pct(record.kpis.defectRate, 1)}`, ops.breakdown ? 'Breakdown this quarter' : 'No breakdown']
      : [`Hours ${compact(ops.hoursRequired)} needed / ${compact(ops.hoursAvailable)} available`, `Utilisation ${pct(record.kpis.utilisation)}`, ops.subcontracted ? `Subcontracted ${compact(ops.subcontracted)}` : 'Nothing subcontracted', `Service level ${pct(record.kpis.serviceLevel)}`],
    tone: ops.breakdown || record.kpis.utilisation > 0.97 ? 'warn' : undefined,
  };
  const stockNode: Node | null = mts
    ? { id: 'fg', x: 300, y: 252, w: 210, h: 66, title: 'Finished goods', lines: [`Opening ${compact(ops.finishedOpening)} → closing ${compact(ops.finishedClosing)}`, `${record.kpis.inventoryCoverageWeeks.toFixed(1)} weeks of cover`] }
    : null;
  const marketNode: Node = {
    id: 'mkt',
    x: 640,
    y: 26,
    w: 224,
    h: 54 + record.segments.length * 34,
    title: 'Market',
    lines: [],
    tone: record.kpis.fillRate < 0.95 ? 'warn' : undefined,
  };
  const cashNode: Node = {
    id: 'cash',
    x: 640,
    y: Math.max(260, marketNode.y + marketNode.h + 22),
    w: 224,
    h: 96,
    title: 'Cash and funding',
    lines: [
      `Closing cash ${money(record.statements.balance.cash, cur)}`,
      `Operating cash flow ${money(record.statements.cashFlow.operating, cur)}`,
      record.statements.balance.revolver > 0 ? `Revolver drawn ${money(record.statements.balance.revolver, cur)}` : 'Revolver undrawn',
    ],
    tone: record.statements.balance.emergencyLoan > 0 ? 'crit' : record.statements.balance.revolver > 0 ? 'warn' : undefined,
  };
  const totalDelivered = record.supply.reduce((a, s) => a + s.delivered, 0) || 1;
  const width = (v: number, max: number) => 2 + 12 * Math.min(1, v / (max || 1));
  const edge = (x1: number, y1: number, x2: number, y2: number, w: number, key: string, label?: string) => {
    const mx = (x1 + x2) / 2;
    const d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
    return (
      <g key={key}>
        <path d={d} fill="none" stroke="var(--rule-strong)" strokeWidth={w} strokeLinecap="round" opacity={0.7} />
        <path d={d} fill="none" stroke="var(--lab)" strokeWidth={Math.max(1.5, w / 3)} strokeDasharray="4 10" className="flow" />
        {label ? (
          <text x={mx} y={Math.min(y1, y2) - w / 2 - 6} textAnchor="middle" style={{ fontSize: 11 }} paintOrder="stroke" stroke="var(--paper-raised)" strokeWidth={4} strokeLinejoin="round">
            {label}
          </text>
        ) : null}
      </g>
    );
  };
  const box = (n: Node) => (
    <g key={n.id}>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill="var(--paper-raised)" stroke={n.tone === 'crit' ? 'var(--crit)' : n.tone === 'warn' ? 'var(--warn)' : 'var(--rule-strong)'} strokeWidth={n.tone ? 1.75 : 1} />
      <text x={n.x + 12} y={n.y + 22} style={{ fill: 'var(--ink)', fontWeight: 600, fontSize: 13 }}>
        {n.tone === 'crit' ? '✕ ' : n.tone === 'warn' ? '! ' : ''}
        {n.title}
      </text>
      {n.lines.map((l, i) => (
        <text key={i} x={n.x + 12} y={n.y + 42 + i * 18} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>
          {l}
        </text>
      ))}
    </g>
  );
  const pools = Object.entries(record.people);
  return (
    <figure style={{ margin: 0 }}>
      <style>{`.flow{animation:flow 1.6s linear infinite}@keyframes flow{to{stroke-dashoffset:-28}}@media (prefers-reduced-motion: reduce){.flow{animation:none}}`}</style>
      <svg className="chart" viewBox={`0 0 ${W} ${H + 70}`} role="img" aria-labelledby="emap-title emap-desc">
        <title id="emap-title">Enterprise map for {record.label}</title>
        <desc id="emap-desc">
          {`Suppliers delivered ${compact(totalDelivered)} units. ${opsNode.title}: ${opsNode.lines.join('; ')}. Demand ${compact(demand)} ${unitWord}, sold ${compact(sold)}, fill rate ${pct(record.kpis.fillRate)}. ${cashNode.lines.join('; ')}.`}
        </desc>
        {supplyNodes.map((n, i) => edge(n.x + n.w, n.y + n.h / 2, opsNode.x, opsNode.y + 40 + i * 14, width(record.supply[i].delivered, totalDelivered), `e-${n.id}`))}
        {edge(opsNode.x + opsNode.w, opsNode.y + 50, marketNode.x, marketNode.y + 40, width(sold, Math.max(sold, demand)), 'e-ops-mkt', `${compact(sold)} ${unitWord} sold`)}
        {stockNode ? edge(opsNode.x + opsNode.w / 2, opsNode.y + opsNode.h, stockNode.x + stockNode.w / 2, stockNode.y, 3, 'e-fg') : null}
        {edge(marketNode.x + marketNode.w / 2, marketNode.y + marketNode.h, cashNode.x + cashNode.w / 2, cashNode.y, 4, 'e-cash')}
        {supplyNodes.map(box)}
        {box(opsNode)}
        {stockNode ? box(stockNode) : null}
        {box(marketNode)}
        <text x={marketNode.x + 12} y={marketNode.y + 42} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>
          Demand {compact(demand)} · fill {pct(record.kpis.fillRate)} · share {pct(record.kpis.marketShare)}
        </text>
        {record.segments.map((g, i) => {
          const name = config.segments.find((x) => x.id === g.segmentId)?.name ?? g.segmentId;
          const yy = marketNode.y + 58 + i * 34;
          return (
            <g key={g.segmentId}>
              <text x={marketNode.x + 12} y={yy + 10} style={{ fill: 'var(--ink-2)', fontSize: 11.5 }}>
                {name.length > 28 ? `${name.slice(0, 27)}…` : name}
              </text>
              <rect x={marketNode.x + 12} y={yy + 15} width={marketNode.w - 70} height={6} rx={3} fill="var(--paper-sunk)" />
              <rect x={marketNode.x + 12} y={yy + 15} width={Math.max(2, (marketNode.w - 70) * Math.min(1, g.playerShare))} height={6} rx={3} fill="var(--s1)" />
              <text x={marketNode.x + marketNode.w - 12} y={yy + 21} textAnchor="end" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                {pct(g.playerShare)}
              </text>
            </g>
          );
        })}
        {box(cashNode)}
        <g>
          <text x={16} y={H + 8} style={{ fill: 'var(--ink)', fontWeight: 600, fontSize: 13 }}>
            People
          </text>
          {pools.map(([k, p], i) => (
            <g key={k}>
              <text x={16 + i * 215} y={H + 30} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>
                {k === 'rnd' ? 'R&D' : k[0].toUpperCase() + k.slice(1)}: {Math.round(p.headcount)} people · {p.leavers ? `${Math.round(p.leavers)} left` : 'none left'}
              </text>
              <text x={16 + i * 215} y={H + 48} style={{ fill: 'var(--ink-3)', fontSize: 11.5 }}>
                engagement {pct(p.engagement)} · workload {pct(p.workload)}
              </text>
            </g>
          ))}
        </g>
      </svg>
    </figure>
  );
}
