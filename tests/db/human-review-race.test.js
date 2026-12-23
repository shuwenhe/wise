'use strict';
const assert=require('node:assert/strict'),{Client}=require('../../adapters/postgres/node_modules/pg');
(async()=>{
 const admin=new Client({connectionString:process.env.WISE_TEST_SUPERUSER_URL}),a=new Client({connectionString:process.env.WISE_TEST_SUPERUSER_URL}),b=new Client({connectionString:process.env.WISE_TEST_SUPERUSER_URL});
 const tenant='00000000-0000-0000-0000-000000000001',user='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',decision='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',issuer='https://login.microsoftonline.com/cccccccc-cccc-cccc-cccc-cccccccccccc/v2.0';
 try{
  await Promise.all([admin.connect(),a.connect(),b.connect()]);
  await admin.query('CREATE ROLE wise_review_race NOLOGIN');await admin.query('GRANT wise_app TO wise_review_race');await admin.query('GRANT SELECT,INSERT ON wise.decision_human_reviews TO wise_review_race');
  await admin.query('INSERT INTO wise.users(id,company_id,email) VALUES($1,$2,$3)',[user,tenant,'race@example.invalid']);await admin.query('INSERT INTO wise.decision_records(id,company_id,payload) VALUES($1,$2,$3::jsonb)',[decision,tenant,JSON.stringify({analysis:'original AI text'})]);
  for(const c of [a,b]){await c.query('SET ROLE wise_review_race');await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ');await c.query("SELECT set_config('wise.tenant_id',$1,true)",[tenant])}
  const pid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  const sql='INSERT INTO wise.decision_human_reviews(id,company_id,decision_id,human_user_id,external_issuer,external_subject,action,reason,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)';
  await a.query(sql,['11111111-1111-1111-1111-111111111111',tenant,decision,user,issuer,'subject-1','approved',null,'race-approved']);
  const competing=b.query(sql,['22222222-2222-2222-2222-222222222222',tenant,decision,user,issuer,'subject-1','rejected','reason','race-rejected']).then(()=>({accepted:true}),e=>({error:e.code}));
  const deadline=Date.now()+5000;let blocked=false;
  while(Date.now()<deadline){const q=await admin.query("SELECT wait_event_type='Lock' AS blocked FROM pg_stat_activity WHERE pid=$1",[pid]);if(q.rows[0]?.blocked){blocked=true;break}await new Promise(r=>setTimeout(r,10))}
  assert.ok(blocked,'competing insert must reach the database lock barrier');await a.query('COMMIT');const outcome=await competing;assert.equal(outcome.error,'23505');await b.query('ROLLBACK');
  const r=await admin.query("SELECT (SELECT count(*) FROM wise.decision_human_reviews WHERE decision_id=$1)::int AS reviews,(SELECT count(*) FROM wise.audit_logs WHERE action LIKE 'decision.human.%' AND metadata->>'decision_id'=$2)::int AS audits,(SELECT payload->>'analysis' FROM wise.decision_records WHERE id=$1) AS analysis",[decision,decision]);assert.deepEqual(r.rows[0],{reviews:1,audits:1,analysis:'original AI text'});
  console.log('concurrent conflicting human review uniqueness and audit: PASS');
 }finally{await Promise.allSettled([admin.end(),a.end(),b.end()])}
})().catch(e=>{console.error(e);process.exitCode=1});
