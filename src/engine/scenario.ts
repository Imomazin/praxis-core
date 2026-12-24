/**
 * Scenario definitions shared by all laboratories.
 *
 * A scenario is versioned data. A session stores (scenarioId, version,
 * engineVersion, seed) and every period's full state snapshot, so a session
 * created today can be replayed exactly even after the scenario or engine is
 * revised (new revisions get a new version number; old ones are retained).
 */
import type { Difficulty, LabId } from './kernel/types';

export interface RubricDimension {
  id: string;
  label: string;
  description: string;
  weight: number;
  /** How the dimension is evidenced. */
  basis: 'outcome' | 'process' | 'reasoning' | 'instructor';
}

export interface Rubric {
  id: string;
  name: string;
  dimensions: RubricDimension[];
}

export interface RoleDefinition {
  id: string;
  title: string;
  responsibilities: string;
  /** Decision categories this role may edit in team mode. */
  decides: string[];
}

export interface ScenarioMeta {
  id: string;
  version: number;
  lab: LabId;
  title: string;
  subtitle: string;
  summary: string;
  organisation: string;
  industry: string;
  region: 'Africa' | 'Europe' | 'Asia' | 'Middle East' | 'Americas' | 'Oceania' | 'Global';
  country: string;
  disciplines: string[];
  defaultDifficulty: Difficulty;
  periodsLabel: string;
  estimatedMinutes: number;
  learningObjectives: string[];
  participantBrief: string[];
  instructorNotes: string[];
  debriefQuestions: string[];
  /** Honest statement of what is fictional and what is informed by documented evidence. */
  provenance: string;
  sources: { label: string; note: string }[];
  roles: RoleDefinition[];
  rubric: Rubric;
  visual: { motif: string; accent: string; image?: string };
  tags: string[];
}
