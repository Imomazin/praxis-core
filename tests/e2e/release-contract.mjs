/**
 * Release contract against a disposable local database or explicitly named
 * Praxis preview deployment. Creates synthetic accounts/workspace only.
 * PRAXIS_SYNTHETIC_QA=1 BASE_URL=http://localhost:3000 node tests/e2e/release-contract.mjs
 * Never run against production, a real cohort, or a real student's data.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const base = new URL(process.env.BASE_URL ?? 'http://localhost:3000');
assert.equal(process.env.PRAXIS_SYNTHETIC_QA, '1', 'Explicit synthetic QA opt-in required');
assert.ok(['localhost', '127.0.0.1'].includes(base.hostname) || /^praxis-core-.+-vivaprojects\.vercel\.app$/.test(base.hostname), 'Only local or Praxis preview hosts allowed');
const uid = randomUUID().slice(0,8);
async function call(actor, path, method='GET', body, expected=200) {
  const headers = { origin: base.origin, ...(actor?.cookie ? { cookie: actor.cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
  const res = await fetch(new URL(path, base), {method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect:'manual'});
  // Do not print cookies, passwords, tokens, or private response bodies.
  assert.ok((Array.isArray(expected) ? expected : [expected]).includes(res.status), `${method} ${path}: expected ${expected}, received ${res.status}`);
  const data = await res.json();
  if (actor) for (const c of res.headers.getSetCookie()) if (c.startsWith('praxis_session=')) actor.cookie = c.split(';')[0];
  return data;
}
async function account(name) {
  const actor = { email: `praxis-qa-${uid}-${name.toLowerCase()}@example.com` };
  const res = await call(actor, '/api/auth/register', 'POST', {fullName:`Synthetic QA ${name}`,email:actor.email,password:randomUUID()+randomUUID()},201);
  actor.id = res.user.userId;
  assert.ok(actor.cookie);
  return actor;
}
const ready = await call(null,'/api/ready');
assert.equal(ready.ready,true);
const admin = await account('Administrator'), marker = await account('Marker'), studentA = await account('Falcon'), studentB = await account('Osprey'), outsider = await account('Outsider');
const {id: org} = await call(admin,'/api/institutions','POST',{name:`Synthetic QA ${uid}`},201);
const {id: cohort,join_code:joinCode} = await call(admin,'/api/cohorts','POST',{organisationId:org,name:'Synthetic QA Capstone'},201);
const staffPath = `/api/institutions/${org}/staff`;
const grant = {userId:marker.id,email:marker.email,action:'grant'};
await call(outsider,staffPath,'POST',grant,404);
await call(admin,staffPath,'POST',grant);
for(const student of [studentA,studentB]) await call(student,'/api/cohorts/join','POST',{joinCode});
await call(admin,staffPath,'POST',{userId:studentA.id,email:studentA.email,action:'grant'},409);
const {teams} = await call(admin,`/api/cohorts/${cohort}/teams`,'POST',{names:['Falcon','Osprey']},201);
for (const [student,name] of [[studentA,'Falcon'],[studentB,'Osprey']]) await call(admin,`/api/cohorts/${cohort}/teams/members`,'PUT',{userId:student.id,teamId:teams.find(t=>t.name===name).id,teamRole:'chief-executive'});
const {id:assignment} = await call(admin,`/api/cohorts/${cohort}/assignments`,'POST',{scenarioKey:'capstone-kestrel',difficulty:'intermediate',mode:'market',seed:123456},201);
const marking = `/api/assignments/${assignment}/marking`, marks = `/api/assignments/${assignment}/marks`, release = `/api/assignments/${assignment}/release`, close = `/api/assignments/${assignment}/close-round`;
await call(admin,marking,'PUT',{secondMarking:true,threshold:10});
await call(marker,marking,'PUT',{secondMarking:false,threshold:100},404);
await call(outsider,marking,'GET',undefined,404);
const duplicated = await Promise.all([call(studentA,'/api/runs','POST',{assignmentId:assignment},[200,201]),call(studentA,'/api/runs','POST',{assignmentId:assignment},[200,201])]);
assert.equal(duplicated[0].id,duplicated[1].id,'Concurrent starts must return one run');
const a = duplicated[0].id, {id:b} = await call(studentB,'/api/runs','POST',{assignmentId:assignment},201);
await call(studentB,`/api/runs/${a}`,'GET',undefined,404);
await call(outsider,`/api/runs/${a}`,'GET',undefined,404);
const cohortList = await call(studentA,'/api/cohorts');
assert.equal(cohortList.participating[0].assignments.find(x=>x.id===assignment).run_id,a);
const run = await call(studentA,`/api/runs/${a}`);
await call(studentA,`/api/runs/${a}/draft`,'PUT',{decisions:run.draft,register:[{category:'strategy',action:{},rationale:'Synthetic QA only: preserve the decision rationale during facilitator clearance.'}],expectedRowVersion:run.run.rowVersion});
const simultaneous = await Promise.all([call(admin,close,'POST',{period:1},[200,409]),call(admin,close,'POST',{period:1},[200,409])]);
assert.equal(simultaneous.filter(x=>x.cleared).length,1,'Only one close may clear a quarter');
assert.equal((await call(studentA,`/api/runs/${a}`)).run.currentPeriod,1);
for(let period=2;period<=run.run.totalPeriods;period++) await call(admin,close,'POST',{period});
await call(admin,close,'POST',{period:run.run.totalPeriods},409);
const sheet=await call(admin,marking);
assert.equal(sheet.rows.length,2);
assert.ok(sheet.rows.every(r=>r.finished && Number.isFinite(r.suggested)),'Suggested scores available without learner debrief');
const debrief=await call(studentA,`/api/runs/${a}/debrief`);
assert.ok(debrief.register.some(r=>r.rationale?.includes('preserve the decision rationale')));
assert.equal(debrief.officialMark,null);
await call(admin,release,'POST',undefined,409);
for(const sessionId of [a,b]) await call(admin,marks,'POST',{sessionId,stage:'first',mark:65,note:'Synthetic QA only'},201);
await call(admin,marking,'PUT',{secondMarking:false,threshold:100},409);
await call(admin,marks,'POST',{sessionId:a,stage:'second',mark:80},409);
const blind=await call(marker,marking);
assert.ok(blind.rows.every(r=>r.first.hidden===true && r.first.mark===undefined));
for(const sessionId of [a,b]) await call(marker,marks,'POST',{sessionId,stage:'second',mark:80,note:'Synthetic QA only'},201);
await call(admin,marks,'POST',{sessionId:a,stage:'agreed',mark:72},400);
for(const sessionId of [a,b]) await call(admin,marks,'POST',{sessionId,stage:'agreed',mark:72,feedback:'Synthetic QA only',note:'Synthetic moderation of a 15-point gap'},201);
await call(marker,release,'POST',undefined,404);
assert.equal((await call(studentA,`/api/runs/${a}/debrief`)).officialMark,null);
await call(admin,release,'POST');
assert.equal((await call(studentA,`/api/runs/${a}/debrief`)).officialMark.mark,72);
await call(admin,marks,'POST',{sessionId:a,stage:'agreed',mark:70,note:'Must be refused'},409);
await call(admin,staffPath,'POST',{...grant,action:'revoke'});
await call(marker,marking,'GET',undefined,404);
console.log(`PASS synthetic release contract ${uid}: isolation, concurrent start/close, draft rationale, suggested scores, blind marking, moderation, release and revocation.`);
