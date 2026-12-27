/**
 * Platform integration tests against a real PostgreSQL database.
 *
 * Run with:  npm run test:api
 * (starts a disposable local PostgreSQL 16 and points TEST_DATABASE_URL at
 * its praxis_test database). The suite resets that database, so it refuses
 * to run against anything that is not a local test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
const safe = !!url && /@(127\.0\.0\.1|localhost):\d+\/praxis_test$/.test(url);

describe.skipIf(!safe)('platform (database)', () => {
  // Imported lazily so the engine-only test run never needs a database.
  let auth: typeof import('@/server/auth');
  let runs: typeof import('@/server/runs');
  let cohorts: typeof import('@/server/cohorts');
  let db: typeof import('@/server/db');
  let marketsApi: typeof import('@/server/markets');
  let marking: typeof import('@/server/marking');
  let exams: typeof import('@/server/exams');

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET = 'test-only-secret-not-used-anywhere-else';
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    await c.query('drop schema public cascade; create schema public;');
    await c.end();
    execFileSync('node', ['scripts/migrate.mjs'], { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
    auth = await import('@/server/auth');
    runs = await import('@/server/runs');
    cohorts = await import('@/server/cohorts');
    db = await import('@/server/db');
    marketsApi = await import('@/server/markets');
    marking = await import('@/server/marking');
    exams = await import('@/server/exams');
  });

  afterAll(async () => {
    await db?.closePool();
  });

  // Minimal CSV reader for our own exports (quoted cells, "" escapes, bare numbers).
  const readCsv = (text: string) =>
    text.trim().split('\n').map((line) => {
      const out: (string | number)[] = [];
      const re = /("((?:[^"]|"")*)"|[^,]*)(,|$)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) && m[0] !== '') {
        out.push(m[2] !== undefined ? m[2].replace(/""/g, '"') : m[1] === '' ? '' : Number(m[1]));
        if (m[3] === '') break;
      }
      return out;
    });
  const asRecords = (text: string) => {
    const [h, ...rows] = readCsv(text);
    return rows.map((r) => Object.fromEntries(h.map((k, i) => [String(k), r[i]])));
  };
  const newUser = async (name: string) => {
    const email = `${name.toLowerCase()}.${Math.random().toString(36).slice(2, 8)}@example.test`;
    const { userId } = await auth.registerUser({ email, password: 'correct horse battery', fullName: name });
    return { email, actor: (await auth.loadActor(userId))! };
  };

  describe('authentication', () => {
    it('registers, signs in, resolves the session token and signs out', async () => {
      const { email } = await newUser('Ada');
      const userId = await auth.authenticate(email, 'correct horse battery');
      const { token } = await auth.createAuthSession(userId, { userAgent: 'vitest' });
      const actor = await auth.actorFromToken(token);
      expect(actor?.email).toBe(email);
      expect(actor?.memberships.some((m) => m.isPersonal && m.role === 'admin')).toBe(true);
      // Only an HMAC of the token is stored.
      const stored = await db.q<{ token_hash: string }>('select token_hash from auth_sessions where user_id = $1', [userId]);
      expect(stored[0].token_hash).not.toBe(token);
      await auth.destroyAuthSession(token);
      expect(await auth.actorFromToken(token)).toBeNull();
    });

    it('rejects duplicates, weak passwords and wrong passwords, then throttles', async () => {
      const { email } = await newUser('Bea');
      await expect(auth.registerUser({ email, password: 'another long password', fullName: 'Bea' })).rejects.toMatchObject({ status: 409 });
      await expect(auth.registerUser({ email: 'short@example.test', password: 'short', fullName: 'S' })).rejects.toMatchObject({ status: 400 });
      for (let i = 0; i < 8; i++) await expect(auth.authenticate(email, 'wrong password!')).rejects.toMatchObject({ status: 401 });
      await expect(auth.authenticate(email, 'correct horse battery')).rejects.toMatchObject({ status: 429 });
    });

    it('ignores malformed tokens', async () => {
      expect(await auth.actorFromToken('not-a-token')).toBeNull();
      expect(await auth.actorFromToken(undefined)).toBeNull();
    });
  });

  describe('practice runs (PRAXIS CORE)', () => {
    it('creates, submits idempotently, enforces period order, completes, verifies and debriefs', async () => {
      const { actor } = await newUser('Cai');
      const { id } = await runs.createRun(actor, { scenarioKey: 'core-kestrel', difficulty: 'intermediate', seed: 77 });
      const r0 = await runs.getRun(actor, id);
      expect(r0.access).toBe('owner');
      // Hidden state is not in the participant view.
      const v0 = r0.view as Record<string, unknown>;
      expect(JSON.stringify(v0.competitors)).not.toContain('marketingIntensity');
      expect(JSON.stringify(v0.economy)).not.toContain('latent');
      const c0 = JSON.stringify(r0.config);
      for (const hidden of ['wPrice', 'outsideUtility', 'targetShare', 'priceResponsiveness', '"reliability"']) expect(c0, hidden).not.toContain(hidden);

      const decisions = r0.draft;
      const register = [{ category: 'commercial', action: {}, rationale: 'Hold price while testing demand response in the core segment.', assumptions: ['Competitors hold price'], confidence: 0.6 }];
      const s1 = await runs.submitPeriod(actor, id, { period: 1, decisions, register, idempotencyKey: 'k-1' });
      expect(s1.replayed).toBe(false);
      expect(s1.run.currentPeriod).toBe(1);
      // Retrying the same request is a no-op that returns the current state.
      const again = await runs.submitPeriod(actor, id, { period: 1, decisions, register, idempotencyKey: 'k-1' });
      expect(again.replayed).toBe(true);
      expect(again.run.currentPeriod).toBe(1);
      // Reusing a key with a different payload is rejected.
      await expect(runs.submitPeriod(actor, id, { period: 1, decisions, register: [], idempotencyKey: 'k-1' })).rejects.toMatchObject({ status: 409 });
      // A stale period is rejected.
      await expect(runs.submitPeriod(actor, id, { period: 1, decisions, register, idempotencyKey: 'k-x' })).rejects.toMatchObject({ status: 409 });
      // Counterfactuals are closed during play.
      await expect(runs.counterfactual(actor, id, { fromPeriod: 1, decisions })).rejects.toMatchObject({ status: 409 });
      await expect(runs.debrief(actor, id)).rejects.toMatchObject({ status: 409 });

      let cur = s1;
      while (cur.run.status === 'active') {
        const p = cur.run.currentPeriod + 1;
        cur = await runs.submitPeriod(actor, id, { period: p, decisions: cur.draft, register: [], idempotencyKey: `k-${p}` });
      }
      expect(cur.run.status).toBe('completed');

      const v = await runs.verifyRun(actor, id);
      expect(v.ok).toBe(true);
      expect(v.periods.length).toBe(cur.run.totalPeriods);

      const d = await runs.debrief(actor, id);
      expect((d.assessment as { weightedScore: number }).weightedScore).toBeGreaterThanOrEqual(0);
      expect(d.register.length).toBe(1);
      const cf = await runs.counterfactual(actor, id, { fromPeriod: 2, decisions: (d.state as { history: { decisions: unknown }[] }).history[1].decisions });
      expect(cf.id).toBeTruthy();
      // Snapshots are immutable.
      await expect(db.q('update sim_snapshots set state_hash = $1 where session_id = $2', ['x', id])).rejects.toThrow(/immutable/);
    });

    it('allows exactly one of two concurrent submissions for the same period', async () => {
      const { actor } = await newUser('Dee');
      const { id } = await runs.createRun(actor, { scenarioKey: 'core-halden', seed: 5 });
      const r = await runs.getRun(actor, id);
      const results = await Promise.allSettled([
        runs.submitPeriod(actor, id, { period: 1, decisions: r.draft, register: [], idempotencyKey: 'a' }),
        runs.submitPeriod(actor, id, { period: 1, decisions: r.draft, register: [], idempotencyKey: 'b' }),
      ]);
      expect(results.filter((x) => x.status === 'fulfilled').length).toBe(1);
      const rejected = results.find((x) => x.status === 'rejected') as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ status: 409 });
    });

    it('withholds decision previews where the difficulty profile disallows them', async () => {
      const { actor } = await newUser('Fay');
      const exec = await runs.createRun(actor, { scenarioKey: 'core-kestrel', seed: 11, difficulty: 'executive' });
      const r = await runs.getRun(actor, exec.id);
      await expect(runs.previewRun(actor, exec.id, r.draft)).rejects.toMatchObject({ status: 403 });
      const easy = await runs.createRun(actor, { scenarioKey: 'core-kestrel', seed: 11, difficulty: 'foundation' });
      const p = (await runs.previewRun(actor, easy.id, (await runs.getRun(actor, easy.id)).draft)) as { lab: string; preview: { replicates: number } };
      expect(p.preview.replicates).toBe(120);
    });

    it('detects draft edit conflicts with optimistic concurrency', async () => {
      const { actor } = await newUser('Eli');
      const { id } = await runs.createRun(actor, { scenarioKey: 'core-ledgerline', seed: 9 });
      const r = await runs.getRun(actor, id);
      const saved = await runs.saveDraft(actor, id, { decisions: r.draft, register: [], expectedRowVersion: r.run.rowVersion });
      expect(saved.rowVersion).toBe(r.run.rowVersion + 1);
      await expect(runs.saveDraft(actor, id, { decisions: r.draft, register: [], expectedRowVersion: r.run.rowVersion })).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('PRAXIS PI', () => {
    it('never exposes the hidden truth to the participant while the programme runs', async () => {
      const { actor } = await newUser('Fen');
      const { id } = await runs.createRun(actor, { scenarioKey: 'pi-northbridge', difficulty: 'intermediate', seed: 3 });
      let r = await runs.getRun(actor, id);
      for (let p = 1; p <= 3; p++) r = await runs.submitPeriod(actor, id, { period: p, decisions: r.draft, register: [], idempotencyKey: `p${p}` });
      const text = JSON.stringify(r.view);
      for (const hidden of ['evmTrue', 'trueStatus', 'trueFinishWeek', 'credibilityDebt', 'estimatingError', 'threatId', 'pendingSignals', 'benefitFactor', '"level"']) {
        expect(text, hidden).not.toContain(hidden);
      }
      // Assumption validity is only known once tested.
      expect(text).not.toContain('"valid":');
      // The scenario configuration sent to participants is the public one.
      const cfg = JSON.stringify(r.config);
      for (const hidden of ['"valid"', 'reportingBias', 'noiseSignals', 'materialiseAt', 'evidenceIfInvalid', 'benefitFactorIfInvalid', '"threshold"']) {
        expect(cfg, hidden).not.toContain(hidden);
      }
      const pv = await runs.previewRun(actor, id, r.draft);
      expect(pv.lab).toBe('pi');
    });
  });

  describe('PRAXIS CAPSTONE', () => {
    it('persists the campaign, keeps hidden truths on the server, verifies replay and reveals at debrief', async () => {
      const { actor } = await newUser('Ines');
      const { id } = await runs.createRun(actor, { scenarioKey: 'capstone-kestrel', difficulty: 'intermediate', seed: 21 });
      let r = await runs.getRun(actor, id);
      expect(r.run.lab).toBe('capstone');
      // Neither the seed nor facilitator notes reach a participant during play.
      expect(r.run.seed).toBeNull();
      expect(JSON.stringify(r.view)).not.toContain('"seed"');
      expect(r.meta.instructorNotes).toEqual([]);
      const first = r.draft as { board: { posture: string | null; propose: string[] }; intelligence: { investigate: string[] } };
      first.board.posture = 'cost';
      first.board.propose = ['erp', 'academy'];
      r = await runs.submitPeriod(actor, id, { period: 1, decisions: first, register: [], idempotencyKey: 'c1' });
      // Investigate the first project report next quarter (an audit).
      const view = r.view as { intel: { id: string; cost: number; related?: { projectId?: string } }[]; projects: unknown[] };
      const report = view.intel.find((i) => i.related?.projectId);
      expect(report).toBeTruthy();
      const second = r.draft as typeof first;
      second.intelligence.investigate = [report!.id];
      r = await runs.submitPeriod(actor, id, { period: 2, decisions: second, register: [], idempotencyKey: 'c2' });
      const text = JSON.stringify(r.view);
      for (const hidden of ['trueCost', 'trueQuarters', 'trueProgress', 'reportingBias', 'progressLog', '"finding"', 'pendingEffects']) expect(text, hidden).not.toContain(hidden);
      const cfg = JSON.stringify(r.config);
      for (const hidden of ['costUncertainty', 'durationUncertainty', 'strategicFit', '"finding"', 'reliability":0', '"events":[{']) expect(cfg, hidden).not.toContain(hidden);
      // The audit revealed a finding to the participant.
      expect(text).toContain('Independent audit');
      // The preview runs on the participant's information set and returns distributions only.
      const pv = (await runs.previewRun(actor, id, r.draft)) as { lab: string; preview: Record<string, unknown> };
      expect(pv.lab).toBe('capstone');
      const pvText = JSON.stringify(pv);
      for (const hidden of ['trueCost', 'trueQuarters', 'trueProgress', 'reportingBias', 'finding', '"seed"']) expect(pvText, hidden).not.toContain(hidden);
      expect((await runs.getRun(actor, id)).run.rowVersion).toBe(r.run.rowVersion);
      // Branches are refused while the run is active.
      await expect(runs.counterfactual(actor, id, { fromPeriod: 1, decisions: {} })).rejects.toMatchObject({ status: 409 });
      for (let p = 3; p <= r.run.totalPeriods && r.run.status === 'active'; p++) r = await runs.submitPeriod(actor, id, { period: p, decisions: r.draft, register: [], idempotencyKey: `c${p}` });
      expect(r.run.status).not.toBe('active');
      const v = await runs.verifyRun(actor, id);
      expect(v.ok).toBe(true);
      const d = await runs.debrief(actor, id);
      expect(d.lab).toBe('capstone');
      const dd = d as unknown as { programmes: { name: string; trueCost: number }[]; intelligence: { investigated: number } };
      expect(dd.programmes.length).toBe(2);
      expect(dd.programmes[0].trueCost).toBeGreaterThan(0);
      expect(dd.intelligence.investigated).toBe(1);
      const cf = (await runs.counterfactual(actor, id, { fromPeriod: 1, decisions: { propose: ['academy'] } })) as { result: { kind: string; original: { programmeSpend: number }; branch: { programmeSpend: number } } };
      expect(cf.result.kind).toBe('open-loop');
      expect(cf.result.branch.programmeSpend).toBeLessThan(cf.result.original.programmeSpend);
    });
  });

  describe('PRAXIS OPERATIONS (institutional)', () => {
    it('runs an assigned Operations run with an instructor event, preview, replay verification, debrief and counterfactual', async () => {
      const fac = await newUser('Kofi');
      const part = await newUser('Lena');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Operations Teaching Group' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Supply chain seminar' });
      const assignment = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'operations-riverbend', difficulty: 'advanced', mode: 'individual', seed: 808 });
      await cohorts.joinCohort(part.actor, { joinCode: cohort.join_code });
      const partActor = (await auth.loadActor(part.actor.userId))!;
      const { id } = await runs.createRun(partActor, { assignmentId: assignment.id });
      let r = await runs.getRun(partActor, id);
      expect(r.run.lab).toBe('operations');
      expect(r.run.totalPeriods).toBe(12);
      expect(r.run.difficulty).toBe('advanced');
      // Facilitator lens and the event catalogue are available to the facilitator only.
      const fr = await runs.getRun(facActor, id);
      expect('instructor' in fr).toBe(true);
      expect(r.instructorEvents.map((e) => e.id)).toEqual([]);
      await expect(cohorts.injectEvent(facActor, { runId: id, eventId: 'cyber-alert' })).rejects.toMatchObject({ status: 400 });
      expect((await cohorts.injectEvent(facActor, { runId: id, eventId: 'ops-port-closure' })).queued).toBe(1);
      // A preview runs on the server and does not change the run.
      const pv = await runs.previewRun(partActor, id, r.draft);
      expect(pv.lab).toBe('operations');
      expect((await runs.getRun(partActor, id)).run.rowVersion).toBe(r.run.rowVersion);
      const firstWeek = { period: 1, decisions: r.draft, register: [{ category: 'operations', action: {}, rationale: 'Hold the default plan while the disruption window approaches and watch the pipeline.', assumptions: ['Primary deliveries hold until week 5'] }], idempotencyKey: 'o1' };
      r = await runs.submitPeriod(partActor, id, firstWeek);
      const view = r.view as { history: { injected: string[] }[] };
      expect(view.history[0].injected).toEqual(['ops-port-closure']);
      // Idempotent resubmission does not advance the run.
      const again = await runs.submitPeriod(partActor, id, firstWeek);
      expect(again.run.currentPeriod).toBe(1);
      for (let p = 2; p <= 12; p++) r = await runs.submitPeriod(partActor, id, { period: p, decisions: { ...(r.draft as object), order: 520 }, register: [], idempotencyKey: `o${p}` });
      expect(r.run.status).toBe('completed');
      expect((await runs.verifyRun(partActor, id)).ok).toBe(true);
      const d = (await runs.debrief(partActor, id)) as unknown as { lab: string; luck: { worlds: number }; assessment: { dimensions: { id: string; score: number | null }[] } };
      expect(d.lab).toBe('operations');
      expect(d.luck.worlds).toBeGreaterThanOrEqual(8);
      expect(d.assessment.dimensions.find((x) => x.id === 'reasoning')!.score).toBeGreaterThan(0);
      const cf = (await runs.counterfactual(partActor, id, { fromPeriod: 2, decisions: { order: 900 } })) as { result: { kind: string } };
      expect(cf.result.kind).toBe('open-loop');
    });
  });

  describe('assessment, moderation and release', () => {
    it('keeps marks blind, separates markers, needs a moderation rationale and shows nothing until release', async () => {
      const admin = await newUser('Wen');
      const second = await newUser('Xan');
      const p1 = await newUser('Yara');
      const p2 = await newUser('Zed');
      const outsider = await newUser('Ola');
      const inst = await cohorts.createInstitution(admin.actor, { name: 'Marking Institute' });
      const aAdmin = inst.actor!;
      // A colleague who marks but is not an administrator (no UI for adding colleagues yet).
      await db.q("insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key = 'facilitator'", [second.actor.userId, inst.id]);
      const aSecond = (await auth.loadActor(second.actor.userId))!;
      const other = await cohorts.createInstitution(outsider.actor, { name: 'Other place' });
      const cohort = await cohorts.createCohort(aAdmin, { organisationId: inst.id, name: 'Assessed cohort' });
      const asg = await cohorts.createAssignment(aAdmin, cohort.id, { scenarioKey: 'pi-northbridge', difficulty: 'foundation', mode: 'individual', seed: 9 });
      const players = [];
      for (const u of [p1, p2]) {
        await cohorts.joinCohort(u.actor, { joinCode: cohort.join_code });
        const a = (await auth.loadActor(u.actor.userId))!;
        const { id } = await runs.createRun(a, { assignmentId: asg.id });
        players.push({ a, id });
      }
      const [r1, r2] = players;
      await expect(marking.markingSheet(other.actor!, asg.id)).rejects.toMatchObject({ status: 404 });
      await expect(marking.markingSheet(r1.a, asg.id)).rejects.toMatchObject({ status: 404 });
      await marking.setMarkingPolicy(aAdmin, asg.id, { secondMarking: true, threshold: 5 });
      // Runs are marked only after they finish.
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'first', mark: 60 })).rejects.toMatchObject({ status: 409 });
      for (const r of players) {
        for (let p = 1; ; p++) {
          const g = await runs.getRun(r.a, r.id);
          if (g.run.status !== 'active') break;
          await runs.submitPeriod(r.a, r.id, { period: p, decisions: g.draft, register: [], idempotencyKey: `m-${r.id}-${p}` });
        }
      }
      // Suggested score exists only as a suggestion.
      await runs.debrief(r1.a, r1.id);
      expect((await runs.debrief(r1.a, r1.id)).officialMark).toBeNull();

      await marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'first', mark: 72 });
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'first', mark: 75 })).rejects.toMatchObject({ status: 409 });
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'second', mark: 70 })).rejects.toMatchObject({ status: 409 });
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'agreed', mark: 72 })).rejects.toMatchObject({ status: 409 });
      // Blind: the second marker cannot see the first mark before recording their own.
      let sheet = await marking.markingSheet(aSecond, asg.id);
      let row = sheet.rows.find((x) => x.sessionId === r1.id)!;
      expect(row.first).toEqual({ hidden: true, yours: false });
      expect(JSON.stringify(sheet)).not.toMatch(/"mark":72/);
      expect(row.suggested).toEqual(expect.any(Number));
      expect(row.canSecondMark).toBe(true);
      await marking.recordMark(aSecond, asg.id, { sessionId: r1.id, stage: 'second', mark: 58, note: 'Weak escalation' });
      sheet = await marking.markingSheet(aSecond, asg.id);
      row = sheet.rows.find((x) => x.sessionId === r1.id)!;
      expect(row).toMatchObject({ first: { mark: 72 }, second: { mark: 58, yours: true }, gap: 14, needsRationale: true, stage: 'awaiting-agreement' });
      // A gap above the threshold needs a written rationale.
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'agreed', mark: 65 })).rejects.toMatchObject({ status: 400 });
      await marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'agreed', mark: 64, note: 'Moderated: escalation was late but justified', feedback: 'Clear reporting; escalate earlier.' });
      // A revision before release is a new row; the latest counts. Rows themselves cannot change.
      await marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'agreed', mark: 66, note: 'Revised after review', feedback: 'Clear reporting; escalate earlier.' });
      await expect(db.q('update assessment_marks set mark = 100')).rejects.toThrow(/immutable/);
      // Only an administrator releases, and only when every run has an agreed mark.
      await expect(marking.releaseMarks(aSecond, asg.id)).rejects.toMatchObject({ status: 404 });
      await expect(marking.releaseMarks(aAdmin, asg.id)).rejects.toMatchObject({ status: 409 });
      expect((await marking.markingSheet(aAdmin, asg.id)).canRelease).toBe(false);
      await marking.recordMark(aSecond, asg.id, { sessionId: r2.id, stage: 'first', mark: 55 });
      await marking.recordMark(aAdmin, asg.id, { sessionId: r2.id, stage: 'second', mark: 57 });
      await marking.recordMark(aSecond, asg.id, { sessionId: r2.id, stage: 'agreed', mark: 56 });
      // Not released yet: participants see no mark.
      expect((await runs.debrief(r1.a, r1.id)).officialMark).toBeNull();
      expect((await marking.markingSheet(aAdmin, asg.id)).canRelease).toBe(true);
      expect(await marking.releaseMarks(aAdmin, asg.id)).toEqual({ released: 2 });
      expect((await runs.debrief(r1.a, r1.id)).officialMark).toMatchObject({ mark: 66, feedback: 'Clear reporting; escalate earlier.' });
      // Internal notes never reach the participant.
      expect(JSON.stringify(await runs.debrief(r1.a, r1.id))).not.toContain('Moderated:');
      await expect(marking.recordMark(aAdmin, asg.id, { sessionId: r1.id, stage: 'agreed', mark: 90 })).rejects.toMatchObject({ status: 409 });
      await expect(marking.setMarkingPolicy(aAdmin, asg.id, { secondMarking: false, threshold: 5 })).rejects.toMatchObject({ status: 409 });
      const actions = (await db.q<{ action: string; detail: unknown }>('select action, detail from audit_log where organisation_id = $1', [inst.id]));
      for (const x of ['marking.policy', 'mark.first', 'mark.second', 'mark.agreed', 'marks.release']) expect(actions.map((y) => y.action)).toContain(x);
      // The audit log records that marks were entered, not their values.
      expect(JSON.stringify(actions.filter((y) => y.action.startsWith('mark.')))).not.toMatch(/"mark":/);
    });
  });

  describe('marking rubrics aligned with learning outcomes', () => {
    it('computes marks from criterion scores, locks the rubric at the first mark and releases only agreed criterion scores', async () => {
      const { capstoneRubricTemplate } = await import('@/lib/rubric');
      const admin = await newUser('Rui');
      const marker = await newUser('Sol');
      const p1 = await newUser('Tam');
      const inst = await cohorts.createInstitution(admin.actor, { name: 'Rubric Institute' });
      const aAdmin = inst.actor!;
      await db.q("insert into memberships (user_id, organisation_id, role_id) select $1, $2, id from roles where key = 'facilitator'", [marker.actor.userId, inst.id]);
      const aMarker = (await auth.loadActor(marker.actor.userId))!;
      const cohort = await cohorts.createCohort(aAdmin, { organisationId: inst.id, name: 'Rubric cohort' });
      const asg = await cohorts.createAssignment(aAdmin, cohort.id, { scenarioKey: 'pi-northbridge', difficulty: 'foundation', mode: 'individual', seed: 4 });
      await cohorts.joinCohort(p1.actor, { joinCode: cohort.join_code });
      const pa = (await auth.loadActor(p1.actor.userId))!;
      const { id } = await runs.createRun(pa, { assignmentId: asg.id });
      for (let p = 1; ; p++) {
        const g = await runs.getRun(pa, id);
        if (g.run.status !== 'active') break;
        await runs.submitPeriod(pa, id, { period: p, decisions: g.draft, register: [], idempotencyKey: `rb-${id}-${p}` });
      }
      const rubric = capstoneRubricTemplate();
      // Only an administrator sets the rubric.
      await expect(marking.setRubric(aMarker, asg.id, rubric)).rejects.toMatchObject({ status: 404 });
      await expect(marking.setRubric(pa, asg.id, rubric)).rejects.toMatchObject({ status: 404 });
      await marking.setRubric(aAdmin, asg.id, rubric);
      expect((await marking.markingSheet(aMarker, asg.id)).rubric).toMatchObject({ title: rubric.title });
      // With a rubric, a typed total is refused and every criterion must be scored.
      await expect(marking.recordMark(aMarker, asg.id, { sessionId: id, stage: 'first', mark: 90 })).rejects.toMatchObject({ status: 400 });
      const full = { performance: 40, strategy: 70, finance: 55.5, uncertainty: 62, stakeholders: 81, reflection: 49 };
      const { reflection: _r, ...partial } = full;
      await expect(marking.recordMark(aMarker, asg.id, { sessionId: id, stage: 'first', criteria: partial })).rejects.toMatchObject({ status: 400 });
      await expect(marking.recordMark(aMarker, asg.id, { sessionId: id, stage: 'first', criteria: { ...full, extra: 100 } })).rejects.toMatchObject({ status: 400 });
      // A mark sent alongside criterion scores is ignored: the server computes it.
      const r = await marking.recordMark(aMarker, asg.id, { sessionId: id, stage: 'first', criteria: full, mark: 99 });
      expect(r.mark).toBe(60.6);
      // The rubric is now locked.
      await expect(marking.setRubric(aAdmin, asg.id, null)).rejects.toMatchObject({ status: 409 });
      await expect(db.q("update assessment_marks set criteria = '{}'::jsonb")).rejects.toThrow(/immutable/);
      const agreed = { performance: 45, strategy: 70, finance: 60, uncertainty: 62, stakeholders: 81, reflection: 55 };
      await marking.recordMark(aAdmin, asg.id, { sessionId: id, stage: 'agreed', criteria: agreed, feedback: 'Solid reading of the accounts.', note: 'INTERNAL-RB' });
      const sheet = await marking.markingSheet(aAdmin, asg.id);
      expect(sheet.rows[0]).toMatchObject({ first: { mark: 60.6, criteria: full }, agreed: { criteria: agreed } });
      expect(sheet.outcomes.map((o) => o.code)).toEqual(['LO1', 'LO2', 'LO3', 'LO4']);
      expect(sheet.outcomes.find((o) => o.code === 'LO2')).toMatchObject({ mean: 60, level: 'Good', n: 1, inLowest: 0 });
      expect((await runs.debrief(pa, id)).officialMark).toBeNull();
      // No export before release, and the cohort export's mark column stays empty.
      await expect(marking.exportReleasedMarksCsv(aAdmin, asg.id)).rejects.toMatchObject({ status: 409 });
      const before = asRecords(await cohorts.exportCohortCsv(aAdmin, cohort.id));
      expect(before.every((x) => x.released_mark === '')).toBe(true);
      await marking.releaseMarks(aAdmin, asg.id);
      await expect(marking.exportReleasedMarksCsv(pa, asg.id)).rejects.toMatchObject({ status: 404 });
      const exp = await marking.exportReleasedMarksCsv(aMarker, asg.id);
      expect(exp.filename).toMatch(/^praxis-released-marks-[a-z0-9-]+\.csv$/);
      const recs = asRecords(exp.csv);
      expect(recs).toHaveLength(1);
      expect(recs[0]).toMatchObject({ name: expect.stringMatching(/^Tam/), mark: 62.8, mark_basis: 'own run', team_mark: '', level: 'Good', 'criterion:finance': 60, 'criterion:performance': 45, 'outcome:LO2': 60, 'outcome:LO4': 81, feedback: 'Solid reading of the accounts.' });
      // Approved marks only: no first-mark scores, notes or suggested scores.
      expect(exp.csv).not.toContain('55.5');
      expect(exp.csv).not.toContain('INTERNAL-RB');
      expect(exp.csv).not.toMatch(/suggest/i);
      const after = asRecords(await cohorts.exportCohortCsv(aAdmin, cohort.id));
      expect(after.length).toBeGreaterThan(0);
      expect(after.every((x) => x.released_mark === 62.8)).toBe(true);
      const official = (await runs.debrief(pa, id)).officialMark!;
      const expected = Math.round((45 * 15 + 70 * 20 + 60 * 20 + 62 * 20 + 81 * 15 + 55 * 10) / 10) / 10;
      expect(official.mark).toBe(expected);
      expect(official.breakdown!.criteria.find((c) => c.id === 'finance')).toMatchObject({ score: 60, weight: 20, level: 'Good', outcomes: ['LO2'] });
      expect(official.breakdown!.outcomes.map((o) => o.code)).toEqual(['LO1', 'LO2', 'LO3', 'LO4']);
      // Only the agreed scores reach the participant: never the first mark's scores or internal notes.
      const shown = JSON.stringify(await runs.debrief(pa, id));
      expect(shown).not.toContain('INTERNAL-RB');
      expect(shown).not.toContain('55.5');
      const audit = await db.q<{ action: string; detail: unknown }>("select action, detail from audit_log where organisation_id = $1 and action in ('marking.rubric', 'mark.first', 'mark.agreed')", [inst.id]);
      expect(audit.map((x) => x.action).sort()).toEqual(['mark.agreed', 'mark.first', 'marking.rubric']);
      expect(JSON.stringify(audit)).not.toMatch(/"finance":|60\.6/);
    });
  });

  describe('contribution portfolio and individual marks within teams', () => {
    it('records who changed what, freezes reflections, and releases each member only their own individual mark', async () => {
      const portfolio = await import('@/server/portfolio');
      const fac = await newUser('Lia');
      const a = await newUser('Max');
      const b = await newUser('Nia');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Portfolio Institute' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Portfolio cohort' });
      const asg = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'core-kestrel', difficulty: 'intermediate', mode: 'team', seed: 33 });
      const solo = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'core-kestrel', difficulty: 'intermediate', mode: 'individual', seed: 34 });
      await expect(marking.setMarkingPolicy(facActor, solo.id, { secondMarking: false, threshold: 10, individualMarks: true })).rejects.toMatchObject({ status: 400 });
      for (const u of [a, b]) await cohorts.joinCohort(u.actor, { joinCode: cohort.join_code });
      const [team] = await cohorts.createTeams(facActor, cohort.id, { names: ['Team Portfolio'] });
      const teamId = (team as { id: string }).id;
      await cohorts.assignTeam(facActor, cohort.id, { userId: a.actor.userId, teamId, teamRole: 'chief-executive' });
      await cohorts.assignTeam(facActor, cohort.id, { userId: b.actor.userId, teamId, teamRole: 'commercial' });
      const aA = (await auth.loadActor(a.actor.userId))!;
      const bA = (await auth.loadActor(b.actor.userId))!;
      const run = await runs.createRun(aA, { assignmentId: asg.id });
      // Policy before any mark: individual marks on.
      await marking.setMarkingPolicy(facActor, asg.id, { secondMarking: false, threshold: 10, individualMarks: true });
      // Quarter 1: the commercial director changes the commercial section twice; the chief executive commits.
      let g = await runs.getRun(bA, run.id);
      const d1 = JSON.parse(JSON.stringify(g.draft));
      d1.commercial.channelInvestment += 5000;
      await runs.saveDraft(bA, run.id, { decisions: d1, register: [], expectedRowVersion: g.run.rowVersion });
      g = await runs.getRun(bA, run.id);
      const d2 = JSON.parse(JSON.stringify(g.draft));
      d2.commercial.channelInvestment += 5000;
      await runs.saveDraft(bA, run.id, { decisions: d2, register: [], expectedRowVersion: g.run.rowVersion });
      // A save that changes nothing is not recorded.
      g = await runs.getRun(bA, run.id);
      await runs.saveDraft(bA, run.id, { decisions: g.draft, register: [], expectedRowVersion: g.run.rowVersion });
      // Reflections open only when the run has finished.
      await expect(portfolio.saveReflection(aA, run.id, { contribution: 'x', learning: '' })).rejects.toMatchObject({ status: 409 });
      for (let p = 1; ; p++) {
        const gg = await runs.getRun(aA, run.id);
        if (gg.run.status !== 'active') break;
        await runs.submitPeriod(aA, run.id, { period: p, decisions: gg.draft, register: [], idempotencyKey: `pf-${p}` });
      }
      const mineB = await portfolio.getReflection(bA, run.id);
      expect(mineB.quarters).toEqual([{ period: 1, sections: ['Commercial'], saves: 2, committed: false }]);
      const mineA = await portfolio.getReflection(aA, run.id);
      expect(mineA.quarters.every((x) => x.committed)).toBe(true);
      expect(mineA.quarters.length).toBeGreaterThan(1);
      // Facilitators read evidence through the marking sheet, not the participant endpoint.
      await expect(portfolio.getReflection(facActor, run.id)).rejects.toMatchObject({ status: 404 });
      await expect(portfolio.submitReflection(bA, run.id)).rejects.toMatchObject({ status: 400 });
      await portfolio.saveReflection(bA, run.id, { contribution: 'I set prices and channel spend in Q1. REFL-NIA', learning: 'Test demand before spending.' });
      await portfolio.saveReflection(aA, run.id, { contribution: 'Draft only, not submitted. REFL-MAX-DRAFT', learning: '' });
      let sheet = await marking.markingSheet(facActor, asg.id);
      let row = sheet.rows[0];
      expect(row.team).toBe(true);
      // Unsubmitted reflections are not shown to markers.
      expect(JSON.stringify(sheet)).not.toContain('REFL-');
      await portfolio.submitReflection(bA, run.id);
      await expect(portfolio.saveReflection(bA, run.id, { contribution: 'changed', learning: '' })).rejects.toMatchObject({ status: 409 });
      await expect(db.q("update sim_reflections set contribution = 'tampered' where submitted_at is not null")).rejects.toThrow(/immutable/);
      sheet = await marking.markingSheet(facActor, asg.id);
      row = sheet.rows[0];
      const nia = row.members.find((m) => m.name.startsWith('Nia'))!;
      expect(nia).toMatchObject({ role: 'Commercial director', quarters: [{ period: 1, sections: ['Commercial'], saves: 2, committed: false }], reflection: { contribution: expect.stringContaining('REFL-NIA') } });
      expect(JSON.stringify(sheet)).not.toContain('REFL-MAX-DRAFT');
      // Individual marks come after the team's agreed mark; a different mark needs a rationale.
      const maxId = a.actor.userId;
      const niaId = b.actor.userId;
      await expect(marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 60, memberId: maxId })).rejects.toMatchObject({ status: 409 });
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'first', mark: 62 });
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 62, feedback: 'TEAM-FEEDBACK' });
      await expect(marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'first', mark: 62, memberId: maxId })).rejects.toMatchObject({ status: 400 });
      await expect(marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 70, memberId: maxId })).rejects.toMatchObject({ status: 400 });
      await expect(marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 62, memberId: fac.actor.userId })).rejects.toMatchObject({ status: 404 });
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 66, memberId: maxId, note: 'INTERNAL-IM: led commits and the board defence', feedback: 'MAX-FEEDBACK' });
      // Not every member has an individual mark yet: release waits.
      expect((await marking.markingSheet(facActor, asg.id)).canRelease).toBe(false);
      await expect(marking.releaseMarks(facActor, asg.id)).rejects.toMatchObject({ status: 409 });
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 62, memberId: niaId });
      expect((await marking.markingSheet(facActor, asg.id)).canRelease).toBe(true);
      await expect(db.q('update assessment_marks set member_id = $1 where individual', [niaId])).rejects.toThrow(/immutable/);
      // Reflections close at release.
      await marking.releaseMarks(facActor, asg.id);
      await expect(portfolio.saveReflection(aA, run.id, { contribution: 'late', learning: '' })).rejects.toMatchObject({ status: 409 });
      const pex = asRecords((await marking.exportReleasedMarksCsv(facActor, asg.id)).csv);
      expect(pex.map((x) => [String(x.name).split('.')[0].split(' ')[0], x.mark, x.mark_basis, x.team_mark, x.team_role, x.feedback])).toEqual([
        ['Max', 66, 'individual', 62, 'Chief executive', 'MAX-FEEDBACK'],
        ['Nia', 62, 'individual', 62, 'Commercial director', 'TEAM-FEEDBACK'],
      ]);
      expect(JSON.stringify(pex)).not.toContain('INTERNAL-IM');
      expect(JSON.stringify(pex)).not.toContain('REFL-');
      const exportAudit = await db.q<{ detail: { rows: number } }>("select detail from audit_log where organisation_id = $1 and action = 'marks.export'", [inst.id]);
      expect(exportAudit.map((x) => x.detail)).toEqual([{ rows: 2 }]);
      const ma = (await runs.debrief(aA, run.id)).officialMark!;
      const mb = (await runs.debrief(bA, run.id)).officialMark!;
      expect(ma).toMatchObject({ mark: 66, feedback: 'MAX-FEEDBACK', team: { mark: 62 } });
      expect(mb).toMatchObject({ mark: 62, feedback: 'TEAM-FEEDBACK', team: { mark: 62 } });
      // Each member sees only their own individual mark, and no internal rationale.
      const shownB = JSON.stringify(await runs.debrief(bA, run.id));
      expect(shownB).not.toContain('MAX-FEEDBACK');
      expect(shownB).not.toContain('INTERNAL-IM');
      expect(shownB).not.toMatch(/"mark":66/);
      const audit = await db.q<{ action: string; detail: unknown }>("select action, detail from audit_log where organisation_id = $1 and action in ('mark.individual', 'reflection.submit')", [inst.id]);
      expect(audit.filter((x) => x.action === 'mark.individual')).toHaveLength(2);
      expect(JSON.stringify(audit)).not.toMatch(/"mark":|REFL/);
    });
  });

  describe('individual board examination', () => {
    it('gives each team member their own paper on the team results, keeps keys server-side until release and freezes submissions', async () => {
      const fac = await newUser('Ines');
      const a = await newUser('Jon');
      const b = await newUser('Kai');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Exam Institute' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Examined cohort' });
      const asg = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'core-kestrel', difficulty: 'intermediate', mode: 'team', seed: 21 });
      for (const u of [a, b]) await cohorts.joinCohort(u.actor, { joinCode: cohort.join_code });
      const aA = (await auth.loadActor(a.actor.userId))!;
      const bA = (await auth.loadActor(b.actor.userId))!;
      const [team] = await cohorts.createTeams(facActor, cohort.id, { names: ['Team Exam'] });
      for (const u of [a, b]) await cohorts.assignTeam(facActor, cohort.id, { userId: u.actor.userId, teamId: (team as { id: string }).id });
      const run = await runs.createRun(aA, { assignmentId: asg.id });
      // No examination until the policy enables it.
      await expect(exams.getExam(aA, run.id)).rejects.toMatchObject({ status: 404 });
      await marking.setMarkingPolicy(facActor, asg.id, { secondMarking: false, threshold: 10, exam: true });
      await expect(exams.getExam(aA, run.id)).rejects.toMatchObject({ status: 409 });
      for (let p = 1; ; p++) {
        const g = await runs.getRun(aA, run.id);
        if (g.run.status !== 'active') break;
        await runs.submitPeriod(aA, run.id, { period: p, decisions: g.draft, register: [], idempotencyKey: `x-${p}` });
      }
      // Facilitators mark; they do not sit the paper.
      await expect(exams.getExam(facActor, run.id)).rejects.toMatchObject({ status: 404 });
      const ea = await exams.getExam(aA, run.id);
      const eb = await exams.getExam(bA, run.id);
      expect(ea.questions).toHaveLength(8);
      expect(JSON.stringify(ea)).not.toMatch(/"keys"|"answer"|"tolerance"|"explanation"/);
      expect(ea.review).toBeNull();
      expect(JSON.stringify(eb.questions)).not.toEqual(JSON.stringify(ea.questions));
      // Resuming returns the same paper.
      expect((await exams.getExam(aA, run.id)).questions).toEqual(ea.questions);
      // Answers are validated against the paper.
      const choice = ea.questions.find((qq) => qq.kind === 'choice');
      if (choice) await expect(exams.saveExamAnswers(aA, run.id, { [choice.id]: 'not-an-option' })).rejects.toMatchObject({ status: 400 });
      const written = ea.questions.filter((qq) => qq.kind === 'written');
      const answers: Record<string, string | number> = Object.fromEntries(written.map((w) => [w.id, `My answer to ${w.id}.`]));
      await exams.saveExamAnswers(aA, run.id, answers);
      expect((await exams.getExam(aA, run.id)).answers).toMatchObject(answers);
      // Keys are stored server-side and papers cannot be swapped.
      await expect(db.q("update exam_attempts set keys = '{}'::jsonb")).rejects.toThrow(/fixed/);
      await exams.submitExam(aA, run.id, answers);
      await expect(exams.saveExamAnswers(aA, run.id, answers)).rejects.toMatchObject({ status: 409 });
      await expect(db.q("update exam_attempts set answers = '{}'::jsonb where submitted_at is not null")).rejects.toThrow(/immutable/);
      // Markers see the evidence; the score is a suggestion and the participant cannot see it before release.
      const sheet = await marking.markingSheet(facActor, asg.id);
      const ev = sheet.rows[0].exams;
      expect(ev).toHaveLength(2);
      const mine = ev.find((e) => e.participant === 'Jon')!;
      expect(mine.objectiveScore).toBe(0);
      expect(mine.written.map((w) => w.answer)).toEqual(written.map((w) => `My answer to ${w.id}.`));
      expect(ev.find((e) => e.participant === 'Kai')!.written.every((w) => w.answer === null)).toBe(true);
      expect(JSON.stringify(await exams.getExam(aA, run.id))).not.toMatch(/objective|"score"/);
      await expect(marking.setMarkingPolicy(facActor, asg.id, { secondMarking: false, threshold: 10, exam: false })).rejects.toMatchObject({ status: 409 });
      // After release: the participant sees the worked keys; unopened papers are closed.
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'first', mark: 61 });
      await marking.recordMark(facActor, asg.id, { sessionId: run.id, stage: 'agreed', mark: 61, feedback: 'Defend with figures.' });
      await marking.releaseMarks(facActor, asg.id);
      const after = await exams.getExam(aA, run.id);
      expect(after.review).toMatchObject({ score: 0, objective: 6 });
      expect(after.review!.items.filter((i) => i.correct === null)).toHaveLength(2);
      expect((await exams.getExam(bA, run.id)).review).toBeNull();
      const actions = await db.q<{ action: string; detail: unknown }>("select action, detail from audit_log where organisation_id = $1 and action like 'exam.%'", [inst.id]);
      expect(actions.map((x) => x.action).sort()).toEqual(['exam.start', 'exam.start', 'exam.submit']);
      expect(JSON.stringify(actions)).not.toMatch(/score/);
    });
  });

  describe('executive roles and decision rights', () => {
    it('lets each director change only their own areas and only the chief executive commit', async () => {
      const fac = await newUser('Sol');
      const ceo = await newUser('Tam');
      const fin = await newUser('Uma');
      const ops = await newUser('Vic');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Roles Institute' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Board cohort' });
      const asg = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'capstone-kestrel', difficulty: 'intermediate', mode: 'team' });
      const [team, other] = (await cohorts.createTeams(facActor, cohort.id, { names: ['Helios', 'Nyx'] })) as { id: string }[];
      for (const u of [ceo, fin, ops]) {
        await cohorts.joinCohort(u.actor, { joinCode: cohort.join_code });
        await cohorts.assignTeam(facActor, cohort.id, { userId: u.actor.userId, teamId: team.id });
      }
      const [aCeo, aFin, aOps] = await Promise.all([ceo, fin, ops].map(async (u) => (await auth.loadActor(u.actor.userId))!));
      const { id: runId } = await runs.createRun(aFin, { assignmentId: asg.id });
      // No chief executive yet: everyone edits everything, as before.
      expect((await runs.getRun(aFin, runId)).rights).toMatchObject({ enforced: false, canCommit: true });

      await cohorts.assignTeam(facActor, cohort.id, { userId: ceo.actor.userId, teamId: team.id, teamRole: 'chief-executive' });
      await cohorts.assignTeam(facActor, cohort.id, { userId: fin.actor.userId, teamId: team.id, teamRole: 'Finance director' });
      await expect(cohorts.assignTeam(facActor, cohort.id, { userId: ops.actor.userId, teamId: team.id, teamRole: 'chief-executive' })).rejects.toMatchObject({ status: 409 });
      await expect(cohorts.assignTeam(facActor, cohort.id, { userId: ops.actor.userId, teamId: team.id, teamRole: 'Treasurer' })).rejects.toMatchObject({ status: 400 });
      // Changing only the team (same team) keeps the role.
      await cohorts.assignTeam(facActor, cohort.id, { userId: fin.actor.userId, teamId: team.id });

      const rFin = await runs.getRun(aFin, runId);
      expect(rFin.rights).toMatchObject({ enforced: true, role: 'finance', sections: ['core.finance'], canCommit: false });
      const rCeo = await runs.getRun(aCeo, runId);
      // Operations has no holder, so it falls to the chief executive.
      expect(rCeo.rights!.sections).toEqual(expect.arrayContaining(['board', 'intelligence', 'core.operations', 'core.commercial']));
      expect(rCeo.rights!.sections).not.toContain('core.finance');
      expect((await runs.getRun(aOps, runId)).rights).toMatchObject({ enforced: true, role: null, sections: [], canCommit: false });

      type D = { core: { finance: { dividend: number }; commercial: { products: Record<string, { price: number }> } }; board: { posture: string | null } };
      const base = rFin.draft as D;
      const pid = Object.keys(base.core.commercial.products)[0];
      const origPrice = base.core.commercial.products[pid].price;
      // The finance director sets a dividend and also tries to change a price: only the dividend is stored.
      const tamper = structuredClone(base);
      tamper.core.finance.dividend = 12345;
      tamper.core.commercial.products[pid].price = origPrice * 2;
      const saved = await runs.saveDraft(aFin, runId, { decisions: tamper, register: [{ category: 'integrated', action: {}, rationale: 'not mine to write' }], expectedRowVersion: rFin.run.rowVersion });
      expect((saved as { draft: D }).draft.core.finance.dividend).toBe(12345);
      expect((saved as { draft: D }).draft.core.commercial.products[pid].price).toBe(origPrice);
      // The chief executive saves from a stale copy: no conflict, and the dividend survives.
      const ceoDraft = structuredClone(base);
      ceoDraft.board.posture = 'cost';
      ceoDraft.core.finance.dividend = 0;
      await runs.saveDraft(aCeo, runId, { decisions: ceoDraft, register: [{ category: 'integrated', action: {}, rationale: 'Cost leadership' }], expectedRowVersion: rCeo.run.rowVersion });
      const merged = (await runs.getRun(aCeo, runId)).draft as D;
      expect(merged.board.posture).toBe('cost');
      expect(merged.core.finance.dividend).toBe(12345);
      expect((await runs.getRun(aCeo, runId)).draftRegister).toEqual([expect.objectContaining({ rationale: 'Cost leadership' })]);
      // A member without a role cannot change anything; only the chief executive commits.
      await expect(runs.saveDraft(aOps, runId, { decisions: base, register: [], expectedRowVersion: 0 })).rejects.toMatchObject({ status: 403 });
      await expect(runs.submitPeriod(aFin, runId, { period: 1, decisions: merged, register: [], idempotencyKey: 'fin-1' })).rejects.toMatchObject({ status: 403 });
      // The chief executive's request cannot override finance either.
      const forged = structuredClone(merged);
      forged.core.finance.dividend = 0;
      const out = await runs.submitPeriod(aCeo, runId, { period: 1, decisions: forged, register: [], idempotencyKey: 'ceo-1' });
      expect(out.run.currentPeriod).toBe(1);
      const committed = await db.q<{ decisions: { core: { finance: { dividend: number } } }; submitted_by: string }>('select decisions, submitted_by from sim_decisions where session_id = $1 and period = 1', [runId]);
      expect(committed[0].decisions.core.finance.dividend).toBe(12345);
      expect(committed[0].submitted_by).toBe(ceo.actor.userId);
      // Once a team has started, membership is frozen (roles may still change), so the finance director keeps their seat and role.
      await expect(cohorts.assignTeam(facActor, cohort.id, { userId: fin.actor.userId, teamId: other.id })).rejects.toMatchObject({ status: 409 });
      expect((await db.q<{ team_role: string | null }>('select team_role from cohort_members where user_id = $1', [fin.actor.userId]))[0].team_role).toBe('finance');
      const actions = (await db.q<{ action: string }>('select action from audit_log where organisation_id = $1', [inst.id])).map((x) => x.action);
      expect(actions).toContain('team.assign');
    });
  });

  describe('PRAXIS CAPSTONE shared market', () => {
    it('clears rounds only when every team has committed, replays each team exactly and keeps teams apart', async () => {
      const fac = await newUser('Nia');
      const p1 = await newUser('Omar');
      const p2 = await newUser('Pia');
      const p3 = await newUser('Quinn');
      const outsiderFac = await newUser('Rui');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Market Institute' });
      const facActor = inst.actor!;
      const other = await cohorts.createInstitution(outsiderFac.actor, { name: 'Elsewhere' });
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Strategy capstone' });
      await expect(cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'core-kestrel', difficulty: 'intermediate', mode: 'market' })).rejects.toMatchObject({ status: 400 });
      const asg = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'capstone-kestrel', difficulty: 'intermediate', mode: 'market', seed: 77 });
      const teams = (await cohorts.createTeams(facActor, cohort.id, { names: ['Aurora', 'Borealis', 'Cirrus'] })) as { id: string; name: string }[];
      for (const [u, t] of [[p1, 0], [p2, 1], [p3, 2]] as const) {
        await cohorts.joinCohort(u.actor, { joinCode: cohort.join_code });
        await cohorts.assignTeam(facActor, cohort.id, { userId: u.actor.userId, teamId: teams[t].id });
      }
      const a1 = (await auth.loadActor(p1.actor.userId))!;
      const a2 = (await auth.loadActor(p2.actor.userId))!;
      const a3 = (await auth.loadActor(p3.actor.userId))!;
      const { id: runA } = await runs.createRun(a1, { assignmentId: asg.id });
      const { id: runB } = await runs.createRun(a2, { assignmentId: asg.id });
      const seeds = await db.q<{ seed: string; market_label: string }>('select seed, market_label from sim_sessions where id = any($1) order by market_label', [[runA, runB]]);
      expect(seeds.map((x) => x.market_label)).toEqual(['Aurora', 'Borealis']);
      expect(seeds[0].seed).not.toBe(seeds[1].seed);

      let ra = await runs.getRun(a1, runA);
      expect(ra.market).toMatchObject({ playing: 2, committed: 0, deciding: 1, waiting: false });
      // Aurora commits first: nothing clears until Borealis commits.
      const q1 = { period: 1, decisions: { ...(ra.draft as object), board: { posture: 'cost', propose: ['erp'], projects: {} } }, register: [], idempotencyKey: 'a1' };
      const first = await runs.submitPeriod(a1, runA, q1);
      expect(first).toMatchObject({ cleared: false });
      expect(first.market).toMatchObject({ committed: 1, waiting: true });
      expect(first.run.currentPeriod).toBe(0);
      expect(await runs.submitPeriod(a1, runA, q1)).toMatchObject({ replayed: true });
      await expect(runs.submitPeriod(a1, runA, { ...q1, idempotencyKey: 'a1-again' })).rejects.toMatchObject({ status: 409 });
      // A preview during the round assumes the other team matches Aurora's opening offer.
      const pv = (await runs.previewRun(a2, runB, (await runs.getRun(a2, runB)).draft)) as { preview: { basis: string } };
      expect(pv.preview.basis).toMatch(/other teams are assumed/i);
      const rb = await runs.getRun(a2, runB);
      const second = await runs.submitPeriod(a2, runB, { period: 1, decisions: { ...(rb.draft as object), board: { posture: 'differentiation', propose: [], projects: {} } }, register: [], idempotencyKey: 'b1' });
      expect(second).toMatchObject({ cleared: true });
      expect(second.run.currentPeriod).toBe(1);
      ra = await runs.getRun(a1, runA);
      expect(ra.run.currentPeriod).toBe(1);
      const rec = (ra.view as { core: { history: { market: { rivals: { name: string; avgPrice: number; shareEstimate: number }[] } }[] } }).core.history[0].market;
      expect(rec.rivals.map((r) => r.name)).toEqual(['Borealis']);
      // Another team's offer details and the round record never reach a participant.
      const text = JSON.stringify(ra);
      for (const hidden of ['rivalSales', '"offers"', 'potentialScale', 'shareFactor']) expect(text, hidden).not.toContain(hidden);
      // The market has started: a late team cannot join.
      await expect(runs.createRun(a3, { assignmentId: asg.id })).rejects.toMatchObject({ status: 409 });

      // Quarter 2: only Aurora commits; the facilitator closes the round with Borealis's saved draft.
      await runs.submitPeriod(a1, runA, { period: 2, decisions: ra.draft, register: [], idempotencyKey: 'a2' });
      await expect(marketsApi.closeRound(other.actor!, asg.id)).rejects.toMatchObject({ status: 404 });
      await expect(marketsApi.closeRound(a1, asg.id)).rejects.toMatchObject({ status: 404 });
      const closed = await marketsApi.closeRound(facActor, asg.id);
      expect(closed).toMatchObject({ period: 2, cleared: true, filledFromDraft: ['Borealis'] });

      // Play to the end, each team committing in turn.
      for (let p = 3; ; p++) {
        const [xa, xb] = [await runs.getRun(a1, runA), await runs.getRun(a2, runB)];
        if (xa.run.status !== 'active' && xb.run.status !== 'active') break;
        if (xb.run.status === 'active') await runs.submitPeriod(a2, runB, { period: p, decisions: xb.draft, register: [], idempotencyKey: `b${p}` });
        if (xa.run.status === 'active') await runs.submitPeriod(a1, runA, { period: p, decisions: xa.draft, register: [], idempotencyKey: `a${p}` });
      }
      const m = await db.q<{ status: string; period: number }>('select status, period from sim_markets where assignment_id = $1', [asg.id]);
      expect(m[0].status).toBe('completed');
      expect((await db.q('select 1 from sim_market_rounds where market_id = (select id from sim_markets where assignment_id = $1)', [asg.id])).length).toBe(m[0].period);
      await expect(db.q('update sim_market_rounds set period = period')).rejects.toThrow(/immutable/);
      // Each team's run replays exactly from its own decisions and the stored rounds.
      expect((await runs.verifyRun(a1, runA)).ok).toBe(true);
      expect((await runs.verifyRun(a2, runB)).ok).toBe(true);
      const d = (await runs.debrief(a1, runA)) as unknown as { lab: string; assessment: { dimensions: { id: string; evidence: string[] }[] } };
      expect(d.lab).toBe('capstone');
      const cf = (await runs.counterfactual(a1, runA, { fromPeriod: 1, decisions: { propose: [] } })) as { result: { notes: string[] } };
      expect(cf.result.notes.join(' ')).toMatch(/other teams are held/i);
      const actions = (await db.q<{ action: string }>('select action from audit_log where organisation_id = $1', [inst.id])).map((x) => x.action);
      for (const x of ['market.commit', 'market.clear', 'market.close_round']) expect(actions).toContain(x);
    });
  });

  describe('institutions, cohorts and tenancy', () => {
    it('runs a cohort end to end with isolation between institutions', async () => {
      const fac = await newUser('Gita');
      const part = await newUser('Hal');
      const outsider = await newUser('Ines');
      const otherFac = await newUser('Jon');

      const inst = await cohorts.createInstitution(fac.actor, { name: 'Demonstration Institute' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'MSc Project Management — Group A' });
      const assignment = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'pi-northbridge', difficulty: 'advanced', mode: 'individual', seed: 1234 });

      const other = await cohorts.createInstitution(otherFac.actor, { name: 'Another Institution' });
      const otherActor = other.actor!;

      // The participant joins with the code and starts the assigned run.
      await cohorts.joinCohort(part.actor, { joinCode: cohort.join_code.toLowerCase() });
      const partActor = (await auth.loadActor(part.actor.userId))!;
      const { id: runId } = await runs.createRun(partActor, { assignmentId: assignment.id });
      const again = await runs.createRun(partActor, { assignmentId: assignment.id });
      expect(again).toMatchObject({ id: runId, existing: true });
      const r = await runs.getRun(partActor, runId);
      expect(r.run.seed).toBe(1234);
      expect(r.run.difficulty).toBe('advanced');

      // Isolation: outsiders and other institutions' facilitators see nothing.
      await expect(runs.getRun(outsider.actor, runId)).rejects.toMatchObject({ status: 404 });
      await expect(runs.getRun(otherActor, runId)).rejects.toMatchObject({ status: 404 });
      await expect(runs.submitPeriod(outsider.actor, runId, { period: 1, decisions: r.draft, register: [], idempotencyKey: 'z' })).rejects.toMatchObject({ status: 404 });
      await expect(cohorts.cohortDetail(otherActor, cohort.id)).rejects.toMatchObject({ status: 404 });
      await expect(cohorts.cohortDetail(partActor, cohort.id)).rejects.toMatchObject({ status: 404 });
      await expect(cohorts.injectEvent(otherActor, { runId, eventId: 'cyber-alert' })).rejects.toMatchObject({ status: 404 });
      await expect(cohorts.injectEvent(partActor, { runId, eventId: 'cyber-alert' })).rejects.toMatchObject({ status: 403 });
      await expect(cohorts.createAssignment(otherActor, cohort.id, { scenarioKey: 'core-kestrel', difficulty: 'foundation', mode: 'individual' })).rejects.toMatchObject({ status: 404 });
      // An assignment cannot be started by someone outside the cohort.
      await expect(runs.createRun(outsider.actor, { assignmentId: assignment.id })).rejects.toMatchObject({ status: 404 });

      // The facilitator sees the run with the instructor lens and injects an event.
      const fr = await runs.getRun(facActor, runId);
      expect(fr.access).toBe('facilitator');
      expect('instructor' in fr).toBe(true);
      await expect(cohorts.injectEvent(facActor, { runId, eventId: 'not-an-event' })).rejects.toMatchObject({ status: 400 });
      const inj = await cohorts.injectEvent(facActor, { assignmentId: assignment.id, eventId: 'cyber-alert', note: 'Week 3 surprise' });
      expect(inj.queued).toBe(1);
      const s1 = await runs.submitPeriod(partActor, runId, { period: 1, decisions: r.draft, register: [], idempotencyKey: 'c1' });
      const rec = (s1.view as { history: { events: string[] }[] }).history[0];
      expect(rec.events).toContain('cyber-alert');
      expect((await runs.verifyRun(partActor, runId)).ok).toBe(true);

      const detail = await cohorts.cohortDetail(facActor, cohort.id);
      expect(detail.runs.length).toBe(1);
      expect(detail.members.some((m) => m.user_id === part.actor.userId)).toBe(true);
      const csv = await cohorts.exportCohortCsv(facActor, cohort.id);
      expect(csv.split('\n')[0]).toContain('participant_or_team');
      expect(csv).toContain('Hal');
      // Numbers stay numeric (negatives included); text that a spreadsheet would run as a formula is neutralised.
      expect(cohorts.csvCell(-0.5)).toBe('-0.5');
      expect(cohorts.csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
      expect(cohorts.csvCell('-1+1')).toBe('"\'-1+1"');

      const list = await cohorts.listCohorts(partActor);
      expect(list.participating[0].assignments[0].run_id).toBe(runId);

      // Every consequential action was audited.
      const actions = (await db.q<{ action: string }>('select action from audit_log where organisation_id = $1', [inst.id])).map((a) => a.action);
      for (const a of ['institution.create', 'cohort.create', 'assignment.create', 'cohort.join', 'run.create', 'run.inject', 'run.submit', 'cohort.export']) expect(actions).toContain(a);
      await expect(db.q('update audit_log set action = $1', ['tampered'])).rejects.toThrow(/append-only/);
    });

    it('runs team assignments as one shared session per team', async () => {
      const fac = await newUser('Kim');
      const a = await newUser('Lee');
      const b = await newUser('Mo');
      const inst = await cohorts.createInstitution(fac.actor, { name: 'Team Institute' });
      const facActor = inst.actor!;
      const cohort = await cohorts.createCohort(facActor, { organisationId: inst.id, name: 'Exec cohort' });
      const asg = await cohorts.createAssignment(facActor, cohort.id, { scenarioKey: 'core-adebayo', difficulty: 'executive', mode: 'team' });
      await cohorts.joinCohort(a.actor, { joinCode: cohort.join_code });
      await cohorts.joinCohort(b.actor, { joinCode: cohort.join_code });
      const aActor = (await auth.loadActor(a.actor.userId))!;
      const bActor = (await auth.loadActor(b.actor.userId))!;
      await expect(runs.createRun(aActor, { assignmentId: asg.id })).rejects.toMatchObject({ status: 409 });
      const [team] = await cohorts.createTeams(facActor, cohort.id, { names: ['Team Lagos'] });
      await cohorts.assignTeam(facActor, cohort.id, { userId: a.actor.userId, teamId: (team as { id: string }).id, teamRole: 'Finance' });
      await cohorts.assignTeam(facActor, cohort.id, { userId: b.actor.userId, teamId: (team as { id: string }).id, teamRole: 'Operations' });
      const ra = await runs.createRun(aActor, { assignmentId: asg.id });
      const rb = await runs.createRun(bActor, { assignmentId: asg.id });
      expect(rb.id).toBe(ra.id);
      const viewB = await runs.getRun(bActor, ra.id);
      expect(viewB.access).toBe('team');
      const saved = await runs.saveDraft(aActor, ra.id, { decisions: viewB.draft, register: [], expectedRowVersion: viewB.run.rowVersion });
      await expect(runs.saveDraft(bActor, ra.id, { decisions: viewB.draft, register: [], expectedRowVersion: viewB.run.rowVersion })).rejects.toMatchObject({ status: 409 });
      const viewB2 = await runs.getRun(bActor, ra.id);
      expect(viewB2.run.rowVersion).toBe(saved.rowVersion);
    });
  });
});
