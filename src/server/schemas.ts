/** Request schemas for the HTTP API (validated at the boundary). */
import { z } from 'zod';
import { criterionScoresSchema, rubricSchema } from '@/lib/rubric';

export const difficulty = z.enum(['foundation', 'intermediate', 'advanced', 'executive']);

export const registerBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(200),
  fullName: z.string().trim().min(1).max(120),
});
export const loginBody = z.object({ email: z.string().trim().max(254), password: z.string().max(200) });

export const registerEntry = z.object({
  category: z.string().max(60),
  action: z.record(z.string(), z.unknown()).default({}),
  rationale: z.string().max(4000).optional(),
  assumptions: z.array(z.string().max(500)).max(20).optional(),
  expectedConsequences: z.string().max(2000).optional(),
  rejectedAlternatives: z.array(z.string().max(500)).max(10).optional(),
  confidence: z.number().min(0).max(1).optional(),
  relatedRisks: z.array(z.string().max(200)).max(20).optional(),
  predictions: z.array(z.object({ metric: z.string().max(60), direction: z.enum(['up', 'down', 'flat']) })).max(20).optional(),
});

export const createRunBody = z.object({
  scenarioKey: z.string().max(80).optional(),
  difficulty: difficulty.optional(),
  seed: z.number().int().min(1).max(2_147_483_646).optional(),
  assignmentId: z.string().uuid().optional(),
});

export const draftBody = z.object({
  decisions: z.unknown(),
  register: z.array(registerEntry).max(40).default([]),
  expectedRowVersion: z.number().int().min(0),
});

export const submitBody = z.object({
  period: z.number().int().min(1).max(200),
  decisions: z.unknown(),
  register: z.array(registerEntry).max(40).default([]),
  idempotencyKey: z.string().min(8).max(100).optional(),
});

export const previewBody = z.object({ decisions: z.unknown() });
export const counterfactualBody = z.object({ fromPeriod: z.number().int().min(1).max(200), decisions: z.unknown() });

export const institutionBody = z.object({ name: z.string().trim().min(3).max(160) });
export const cohortBody = z.object({ organisationId: z.string().uuid(), name: z.string().trim().min(2).max(160), description: z.string().max(2000).optional() });
export const joinBody = z.object({ joinCode: z.string().trim().min(4).max(20) });
export const assignmentBody = z.object({
  scenarioKey: z.string().max(80),
  difficulty,
  mode: z.enum(['individual', 'team', 'market']).default('individual'),
  title: z.string().max(160).optional(),
  seed: z.number().int().min(1).max(2_147_483_646).optional(),
  closesAt: z.string().datetime().nullable().optional(),
});
export const teamsBody = z.object({ names: z.array(z.string().trim().min(1).max(80)).min(1).max(50) });
export const teamMemberBody = z.object({ userId: z.string().uuid(), teamId: z.string().uuid().nullable(), teamRole: z.string().max(80).nullable().optional() });
export const injectionBody = z
  .object({ runId: z.string().uuid().optional(), assignmentId: z.string().uuid().optional(), eventId: z.string().max(80), note: z.string().max(500).optional() })
  .refine((v) => Boolean(v.runId) !== Boolean(v.assignmentId), 'Give either runId or assignmentId.');

export const markingPolicyBody = z.object({ secondMarking: z.boolean(), threshold: z.number().min(0).max(100), exam: z.boolean().optional(), individualMarks: z.boolean().optional() });
/** Exam answers: question id to a number, a numeric string, an option id or written text. Validated against the paper on the server. */
export const examAnswersBody = z.object({ answers: z.record(z.string().max(40), z.union([z.string().max(4000), z.number()])) });
export const markBody = z.object({
  sessionId: z.string().uuid(),
  stage: z.enum(['first', 'second', 'agreed']),
  // One decimal place at most, 0..100.
  mark: z.number().min(0).max(100).refine((v) => Math.round(v * 10) === v * 10, 'Use at most one decimal place.').optional(),
  /** Criterion scores when the assignment has a rubric; the server computes the mark from them. */
  criteria: criterionScoresSchema.optional(),
  /** A team member's individual mark (agreed stage, policy individualMarks). */
  memberId: z.string().uuid().optional(),
  feedback: z.string().max(4000).optional(),
  note: z.string().max(4000).optional(),
});
export const rubricBody = z.object({ rubric: rubricSchema.nullable() });
export const reflectionBody = z.object({ contribution: z.string().max(6000), learning: z.string().max(6000) });
