/**
 * Institutional catalogue entries for the three Operations contexts. The
 * operating parameters are the formative model's own (model.ts); the
 * organisations are fictional and every figure is an illustrative teaching
 * assumption.
 */
import type { RoleDefinition, Rubric, ScenarioMeta } from '../scenario';
import { OPERATIONS_SCENARIOS, type OperationsScenario } from './model';
import { OPERATIONS_INSTRUCTOR_EVENTS, type OperationsLabConfig } from './lab';

export const OPERATIONS_RUBRIC: Rubric = {
  id: 'operations-v1',
  name: 'Operations and supply chain',
  dimensions: [
    { id: 'service', label: 'Customer service', description: 'Immediate service against the scenario target.', weight: 0.2, basis: 'outcome' },
    { id: 'cost', label: 'Cost control', description: 'Total operating outlay against the scenario target.', weight: 0.15, basis: 'outcome' },
    { id: 'carbon', label: 'Supply-chain emissions', description: 'Illustrative supply-chain emissions against the scenario target.', weight: 0.1, basis: 'outcome' },
    { id: 'policy', label: 'Robustness of the operating policy', description: 'How the same weekly decisions perform across other random worlds (decision quality net of luck).', weight: 0.3, basis: 'process' },
    { id: 'reasoning', label: 'Quality of reasoning', description: 'Completeness of the decision register: rationale, assumptions, expected consequences, confidence and alternatives.', weight: 0.25, basis: 'reasoning' },
  ],
};

export const OPERATIONS_ROLES: RoleDefinition[] = [
  { id: 'coo', title: 'Chief Operating Officer', responsibilities: 'Production plan, overtime and maintenance.', decides: ['production', 'overtime', 'maintenance', 'inspection'] },
  { id: 'procurement', title: 'Head of Procurement', responsibilities: 'Order quantities, supplier split and expedited buying.', decides: ['order', 'secondaryShare', 'express'] },
];

const REGION: Record<string, ScenarioMeta['region']> = { riverbend: 'Europe', savana: 'Africa', nordwind: 'Europe' };
const COUNTRY: Record<string, string> = { riverbend: 'United Kingdom', savana: 'Ghana', nordwind: 'Denmark' };
const MEDIA: Record<string, string> = { riverbend: 'ambient-05', savana: 'ambient-03', nordwind: 'ambient-06' };

function meta(s: OperationsScenario): ScenarioMeta {
  return {
    id: `operations-${s.id}`,
    version: 1,
    lab: 'operations',
    title: s.name,
    subtitle: s.objective,
    summary: s.description,
    organisation: s.name,
    industry: s.context.split(' · ')[0],
    region: REGION[s.id] ?? 'Global',
    country: COUNTRY[s.id] ?? '',
    disciplines: ['Operations', 'Supply chain', 'Sustainability'],
    defaultDifficulty: 'intermediate',
    periodsLabel: `${s.weeks} weeks`,
    estimatedMinutes: 45 + s.weeks * 3,
    learningObjectives: [
      'Balance service, cost and emissions when supply is uncertain and capacity is constrained.',
      'Use lead times, safety stock and supplier diversification deliberately rather than reactively.',
      'Distinguish a policy that performs well across many worlds from one that was lucky once.',
    ],
    participantBrief: [
      s.description,
      `Objective: ${s.objective}`,
      `Targets over the ${s.weeks} weeks: immediate service at least ${(100 * s.serviceTarget).toFixed(0)}%, total operating outlay at most £${s.costTarget.toLocaleString('en-GB')}, supply-chain emissions at most ${s.carbonTarget.toLocaleString('en-GB')} kg CO₂e (illustrative factors).`,
      'Each week you set the order quantity and supplier split, any expedited buying, the production plan, overtime, maintenance and inspection. Old orders are served first; unserved customers may cancel.',
    ],
    instructorNotes: [
      'Difficulty changes demand volatility, the likelihood of supplier disruption and supplier lead times (see docs/scenarios/operations-institutional.md).',
      'Three instructor events are available: port closure, demand surge and major equipment fault. Each applies to the week it is queued for.',
      'The debrief replays each participant’s exact decisions in other random worlds, so robustness can be discussed separately from outcome.',
    ],
    debriefQuestions: [
      'Which week did your policy depend on most, and what would have happened if that week had gone differently?',
      'Where did safety stock pay for itself, and where did it only tie up cash?',
      'How did your emissions trade off against service during the disruption window?',
    ],
    provenance: 'Fictional organisation. All operating, cost and emission parameters are illustrative teaching assumptions, not estimates for any real company, sector or country. Emission factors are not a validated footprint.',
    sources: [{ label: 'Stylised parameters', note: 'Defined in the Operations model and inspectable by instructors. No proprietary or company-specific data used.' }],
    roles: OPERATIONS_ROLES,
    rubric: OPERATIONS_RUBRIC,
    visual: { motif: 'factory', accent: 'operations', image: `/media/scenarios/${MEDIA[s.id] ?? 'ambient-05'}.mp4` },
    tags: ['operations', 'supply chain', 'disruption', 'inventory', 'sustainability'],
  };
}

export const OPERATIONS_LAB_SCENARIOS: { meta: ScenarioMeta; config: OperationsLabConfig }[] = OPERATIONS_SCENARIOS.map((s) => ({
  meta: meta(s),
  config: { scenario: s, events: OPERATIONS_INSTRUCTOR_EVENTS },
}));
