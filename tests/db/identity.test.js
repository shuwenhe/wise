const assert=require('node:assert/strict');const {spawnSync}=require('node:child_process');const path=require('node:path');
const input=JSON.stringify({id:'id',method:'finance.gross_profit',params:{period:'2026-12'}})+'\n';
for(const tenant of ['', 'invalid', '00000000-0000-0000-0000-00000000000Z']) {const p=spawnSync(path.resolve(__dirname,'../../build/wise-server'),[],{env:{...process.env,WISE_TENANT_ID:tenant,WISE_DB_READY:'1'},input,encoding:'utf8',timeout:5000});assert.equal(p.status,0);assert.equal(JSON.parse(p.stdout).error,'service_identity_unavailable')}
console.log('missing and invalid trusted identities fail closed: PASS');
