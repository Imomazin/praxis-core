/**
 * Types shared by every Praxis laboratory engine.
 */

export const ENGINE_VERSION = '1.0.0';

export type LabId = 'core' | 'pi' | 'capstone' | 'strategy' | 'operations' | 'leadership';

export type Difficulty = 'foundation' | 'intermediate' | 'advanced' | 'executive';

/**
 * Difficulty changes *mechanics*, not the number of questions.
 * Each laboratory reads the parameters that are relevant to it.
 */
export interface DifficultyProfile {
  level: Difficulty;
  /** Multiplier on stochastic volatility (demand noise, supplier failure probability...). */
  volatility: number;
  /** 0 = competitors static, 1 = reactive, >1 = aggressive and faster. */
  competitorReactivity: number;
  /** Multiplier on delays (capex lead time, hiring ramp). */
  lagMultiplier: number;
  /** Market and competitor information is reported with this many periods of lag (0 or 1). */
  informationLag: number;
  /** Standard deviation of noise added to estimates of competitor metrics shown to participants. */
  estimateNoise: number;
  /** Whether scenario events tagged `advanced` are active. */
  advancedEvents: boolean;
  /** UI guidance level. Does not change mechanics. */
  guidance: 'full' | 'light' | 'none';
  /** Whether Monte Carlo decision previews are available to participants. */
  previewAllowed: boolean;
  /** PI: attention points available per period. */
  attentionPoints: number;
  /** PI: multiplier on how quickly latent threats grow. */
  threatGrowth: number;
}

export const DIFFICULTY_PROFILES: Record<Difficulty, DifficultyProfile> = {
  foundation: {
    level: 'foundation',
    volatility: 0.4,
    competitorReactivity: 0.3,
    lagMultiplier: 0.5,
    informationLag: 0,
    estimateNoise: 0,
    advancedEvents: false,
    guidance: 'full',
    previewAllowed: true,
    attentionPoints: 8,
    threatGrowth: 0.75,
  },
  intermediate: {
    level: 'intermediate',
    volatility: 0.8,
    competitorReactivity: 0.8,
    lagMultiplier: 1,
    informationLag: 0,
    estimateNoise: 0.02,
    advancedEvents: false,
    guidance: 'light',
    previewAllowed: true,
    attentionPoints: 6,
    threatGrowth: 1,
  },
  advanced: {
    level: 'advanced',
    volatility: 1,
    competitorReactivity: 1,
    lagMultiplier: 1,
    informationLag: 1,
    estimateNoise: 0.05,
    advancedEvents: true,
    guidance: 'none',
    previewAllowed: true,
    attentionPoints: 5,
    threatGrowth: 1.15,
  },
  executive: {
    level: 'executive',
    volatility: 1.25,
    competitorReactivity: 1.35,
    lagMultiplier: 1.25,
    informationLag: 1,
    estimateNoise: 0.08,
    advancedEvents: true,
    guidance: 'none',
    previewAllowed: false,
    attentionPoints: 4,
    threatGrowth: 1.3,
  },
};

/** A structured explanation of a mechanism that bound or fired this period. */
export interface MechanismTrace {
  id: string;
  domain:
    | 'market'
    | 'operations'
    | 'supply'
    | 'people'
    | 'finance'
    | 'innovation'
    | 'project'
    | 'stakeholder'
    | 'stakeholders'
    | 'event'
    | 'environment'
    | 'governance'
    | 'risk'
    | 'delivery'
    | 'resources';
  kind:
    | 'constraint'
    | 'threshold'
    | 'delay'
    | 'feedback'
    | 'diminishing_returns'
    | 'stochastic'
    | 'competitor'
    | 'event'
    | 'path_dependence'
    | 'decision'
    | 'efficiency';
  title: string;
  detail: string;
  magnitude?: number;
  severity: 'info' | 'watch' | 'warning' | 'critical';
}

/** The decision register record. Everything consequential passes through here. */
export interface DecisionRecordInput {
  category: string;
  /** Structured action payload (lab-specific). */
  action: Record<string, unknown>;
  rationale?: string;
  assumptions?: string[];
  expectedConsequences?: string;
  rejectedAlternatives?: string[];
  /** 0..1 */
  confidence?: number;
  relatedRisks?: string[];
  /** Structured, checkable predictions recorded before the outcome is known. */
  predictions?: Prediction[];
}

export interface Prediction {
  metric: string;
  direction: 'up' | 'down' | 'flat';
}

export interface Notice {
  period: number;
  title: string;
  body: string;
  tone: 'neutral' | 'positive' | 'warning' | 'critical';
  source: string;
}
