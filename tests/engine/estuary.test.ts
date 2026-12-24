import { describe, expect, it } from 'vitest';
import { estuaryConfig as c, estuaryMeta as m } from '@/engine/pi/scenarios/estuary';
import { initPiState, initialBac, piOutcome, defaultPiDecisions, stepPi } from '@/engine/pi/model';
import { runToEnd, replayPi } from '@/engine/pi/analysis';
import { topoOrder } from '@/engine/pi/cpm';
import { assessPi } from '@/engine/pi/assessment';
import { piPublicConfig, piParticipantView } from '@/engine/views';
const start = (seed: number) => initPiState(c, { scenarioId:m.id,scenarioVersion:m.version,seed,difficulty:'advanced' });
describe('PI Estuary infrastructure case', () => {
  it('has a valid dependency graph, reference-integrity and rubric', () => {
    expect(topoOrder(c.activities.map(a=>({id:a.id,duration:a.work/a.plannedFte,predecessors:a.predecessors})))).toHaveLength(c.activities.length);
    for(const a of c.activities) {
      expect(c.pools.some(p=>p.id===a.pool)).toBe(true);
      if(a.signOff) expect(c.stakeholders.some(s=>s.id===a.signOff!.stakeholder)).toBe(true);
    }
    for(const t of c.threats) if(t.rootAssumption) expect(c.assumptions.some(a=>a.id===t.rootAssumption)).toBe(true);
    expect(m.rubric.dimensions.reduce((n,d)=>n+d.weight,0)).toBeCloseTo(1);
    const s = start(41); expect(s.baseline.bac).toBeCloseTo(initialBac(c));
    expect(s.baseline.pvByPeriod.at(-1)).toBeCloseTo(s.baseline.bac,0);
  });
  it('runs and exactly replays ten distinct worlds', () => {
    for(let seed=1;seed<=10;seed++){
      const initial=start(seed), s=runToEnd(c,initial);
      expect(s.status).not.toBe('active'); expect(s.period).toBeLessThanOrEqual(c.periods);
      expect(Number.isFinite(s.actualCost)).toBe(true);
      expect(replayPi(c,initial,s.history,s.history.length)).toEqual(s);
      expect(piOutcome(c,s)).toBeDefined();
    }
  });
  it('tests material grid and commercial assumptions, and leaves the previous state intact', () => {
    const initial=start(41), before=structuredClone(initial), d=defaultPiDecisions(c,initial);
    d.testAssumptions=['grid-capacity','fleet-commitment'];
    const next=stepPi(c,initial,d);
    expect(initial).toEqual(before);
    expect(next.history[0].decisions.testAssumptions).toContain('grid-capacity');
    expect(next.history[0].decisions.testAssumptions).toContain('fleet-commitment');
  });
  it('does not place hidden assumption truths in public config',()=>{
    const view=piPublicConfig(c);
    expect(JSON.stringify(view)).not.toContain('"valid":false');
    expect(JSON.stringify(view)).not.toContain('Previously undocumented services cross two foundation routes');
    expect(piParticipantView(c,start(2))).toBeDefined();
  });
});
