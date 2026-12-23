'use strict';
// Fixed-operation database transport. No arbitrary SQL and no financial calculations.
const {Client}=require('pg');
const {randomUUID}=require('node:crypto');
const {StringDecoder}=require('node:string_decoder');
const LIMIT=65536, MAX_ROWS=500;
let client=null, inTransaction=false, transactionTenant=null, closed=false, busy=false, buffer='';
const decoder=new StringDecoder('utf8');
function reply(id,ok,extra={}) { const line=JSON.stringify({id,ok,...extra})+'\n'; if(Buffer.byteLength(line)>LIMIT) throw Error('response limit'); process.stdout.write(line); }
async function disconnect(){if(!client)return;const c=client;client=null;inTransaction=false;transactionTenant=null;try{await c.end()}catch{}}
async function connect(){
 if(client)return;
 if(!process.env.WISE_DATABASE_URL)throw Error('database configuration unavailable');
 const c=new Client({connectionString:process.env.WISE_DATABASE_URL,connectionTimeoutMillis:3000,query_timeout:4000,statement_timeout:3000,idle_in_transaction_session_timeout:5000,application_name:'wise-db-worker'});
 c.on('error',()=>{disconnect().finally(()=>process.exit(1))});
 try {await c.connect();const r=await c.query("SELECT r.rolsuper,r.rolbypassrls,EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('wise.financial_transactions'::regclass,'wise.audit_logs'::regclass,'wise.decision_records'::regclass,'wise.decision_events'::regclass) AND pg_has_role(current_user,c.relowner,'MEMBER')) AS owns_table,EXISTS (SELECT 1 FROM pg_roles p WHERE (p.rolsuper OR p.rolbypassrls) AND pg_has_role(current_user,p.oid,'MEMBER')) AS privileged_member FROM pg_roles r WHERE r.rolname=current_user");if(r.rows.length!==1||r.rows[0].rolsuper||r.rows[0].rolbypassrls||r.rows[0].owns_table||r.rows[0].privileged_member)throw Error('unsafe database role');client=c} catch(e){try{await c.end()}catch{};throw e}
}
async function execute(m){
 if(!m||typeof m.id!=='string'||!/^\d{1,20}$/.test(m.id)||typeof m.op!=='string')throw Error('invalid message');
 if(m.op==='begin'){
  if(inTransaction||typeof m.tenant!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(m.tenant))throw Error('invalid transaction');
  await connect();await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');inTransaction=true;
  await client.query("SELECT set_config('wise.tenant_id',$1,true)",[m.tenant]);transactionTenant=m.tenant;return {};
 }
 if(!client||!inTransaction)throw Error('transaction required');
 if(m.op==='rows'){
  if(typeof m.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.period)||m.period.startsWith('0000'))throw Error('invalid period');
  const r=await client.query({name:'wise_rows_v1',text:"SELECT id::text, kind, amount::text, currency FROM wise.financial_transactions WHERE occurred_on >= ($1 || '-01')::date AND occurred_on < (($1 || '-01')::date + interval '1 month') ORDER BY occurred_on,id LIMIT 501",values:[m.period]});
  if(r.rows.length>MAX_ROWS)throw Error('row limit');const clock=await client.query('SELECT transaction_timestamp() AS captured_at');return {rows:r.rows,captured_at:clock.rows[0].captured_at.toISOString()};
 }
 if(m.op==='audit'){
  if(typeof m.tenant!=='string'||typeof m.period!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.period))throw Error('invalid audit');
  const action=m.action||'finance.gross_profit';if(!['finance.gross_profit','finance.revenue','finance.cost','finance.gross_margin','analytics.kpi','analytics.compare_periods'].includes(action))throw Error('invalid audit action');
  if(m.compare_to!==undefined && (typeof m.compare_to!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.compare_to)))throw Error('invalid comparison');
  await client.query('INSERT INTO wise.audit_logs(id,company_id,action,metadata) VALUES($1,$2,$3,$4::jsonb)',[randomUUID(),m.tenant,action,JSON.stringify({period:m.period,compare_to:m.compare_to})]);return {};
 }
 if(m.op==='decision_create'){
  if(typeof m.principal!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(m.principal)||!m.payload||typeof m.payload!=='object'||Array.isArray(m.payload)||Buffer.byteLength(JSON.stringify(m.payload))>8192)throw Error('invalid decision');
  const decisionId=randomUUID(),eventId=randomUUID();
  await client.query('INSERT INTO wise.decision_records(id,company_id,payload) VALUES($1,$2,$3::jsonb)',[decisionId,transactionTenant,JSON.stringify(m.payload)]);
  await client.query('INSERT INTO wise.decision_events(id,company_id,decision_id,event_type,principal_id) VALUES($1,$2,$3,$4,$5)',[eventId,transactionTenant,decisionId,'created',m.principal]);
  await client.query('INSERT INTO wise.audit_logs(id,company_id,action,metadata) VALUES($1,$2,$3,$4::jsonb)',[randomUUID(),transactionTenant,'decision.created',JSON.stringify({decision_id:decisionId,principal_id:m.principal})]);
  return {decision_id:decisionId};
 }
 if(m.op==='decision_get'){
  if(typeof m.principal!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(m.principal)||typeof m.decision_id!=='string'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(m.decision_id))throw Error('invalid decision read');
  await client.query('INSERT INTO wise.audit_logs(id,company_id,action,metadata) VALUES($1,$2,$3,$4::jsonb)',[randomUUID(),transactionTenant,'decision.read',JSON.stringify({decision_id:m.decision_id,principal_id:m.principal})]);
  const r=await client.query('SELECT id::text,company_id::text,payload,created_at,updated_at FROM wise.decision_records WHERE id=$1',[m.decision_id]);
  if(!r.rows.length)return {record:null};
  const e=await client.query('SELECT id::text,event_type,principal_id,created_at FROM wise.decision_events WHERE decision_id=$1 ORDER BY created_at,id LIMIT 501',[m.decision_id]);
  if(e.rows.length>500)throw Error('event limit');
  return {record:{...r.rows[0],events:e.rows}};
 }
 if(m.op==='commit'||m.op==='rollback'){await client.query(m.op==='commit'?'COMMIT':'ROLLBACK');inTransaction=false;transactionTenant=null;return {}}
 throw Error('unknown operation');
}
async function handle(line){let m;try{m=JSON.parse(line);const result=await execute(m);reply(m.id,true,result)}catch(e){if(inTransaction&&client){try{await client.query('ROLLBACK')}catch{await disconnect()}inTransaction=false;transactionTenant=null}if(m&&typeof m.id==='string'&&/^\d{1,20}$/.test(m.id))reply(m.id,false,{error:'database_operation_failed'});else process.exitCode=1}}
process.stdin.on('data',chunk=>{if(closed)return;buffer+=decoder.write(chunk);if(Buffer.byteLength(buffer)>LIMIT){closed=true;process.stdin.destroy();disconnect().finally(()=>process.exit(1));return}const at=buffer.indexOf('\n');if(at<0)return;if(busy||buffer.indexOf('\n',at+1)!==-1){closed=true;process.stdin.destroy();disconnect().finally(()=>process.exit(1));return}const line=buffer.slice(0,at);buffer=buffer.slice(at+1);busy=true;process.stdin.pause();handle(line).finally(()=>{busy=false;if(process.exitCode){closed=true;process.stdin.destroy();disconnect().finally(()=>process.exit(1))}else process.stdin.resume()})});
process.stdin.on('end',()=>disconnect());
process.on('SIGTERM',()=>disconnect().finally(()=>process.exit(0)));
