import type { RoleDefinition, Rubric } from '../../scenario';

export const CORE_ROLES: RoleDefinition[] = [
  { id: 'ceo', title: 'Chief Executive', responsibilities: 'Arbitrates trade-offs, approves the final decision set and owns the company narrative.', decides: ['commercial', 'operations', 'supply', 'people', 'innovation', 'finance'] },
  { id: 'cfo', title: 'Finance Director', responsibilities: 'Financing, dividends, payment terms and liquidity.', decides: ['finance'] },
  { id: 'cco', title: 'Commercial Director', responsibilities: 'Pricing, marketing, credit terms and channels.', decides: ['commercial'] },
  { id: 'coo', title: 'Operations Director', responsibilities: 'Production, capacity, maintenance, quality and sourcing.', decides: ['operations', 'supply'] },
  { id: 'chro', title: 'People Director', responsibilities: 'Workforce plan, pay, training and engagement.', decides: ['people'] },
  { id: 'cso', title: 'Strategy & Innovation Director', responsibilities: 'R&D portfolio balance between improvement and exploration.', decides: ['innovation'] },
];

export const CORE_RUBRIC: Rubric = {
  id: 'core-balanced-v1',
  name: 'Balanced enterprise judgement',
  dimensions: [
    { id: 'value', label: 'Value creation', description: 'Cumulative economic profit relative to the scenario benchmark range.', weight: 0.2, basis: 'outcome' },
    { id: 'resilience', label: 'Financial resilience', description: 'Liquidity maintained without emergency funding; closing cash and leverage.', weight: 0.15, basis: 'outcome' },
    { id: 'customer', label: 'Customer & market position', description: 'Average service level, satisfaction and market share trajectory.', weight: 0.15, basis: 'outcome' },
    { id: 'organisation', label: 'Organisational health', description: 'Engagement and retention across the workforce.', weight: 0.1, basis: 'outcome' },
    { id: 'future', label: 'Future capability', description: 'Product quality trajectory, innovation progress and capability.', weight: 0.1, basis: 'outcome' },
    { id: 'reasoning', label: 'Quality of reasoning', description: 'Completeness of the decision register: rationale, assumptions, expected consequences and stated confidence.', weight: 0.2, basis: 'reasoning' },
    { id: 'calibration', label: 'Anticipation & calibration', description: 'Whether expected consequences recorded before each period matched the direction of what happened.', weight: 0.1, basis: 'process' },
  ],
};
