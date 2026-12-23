'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
let seed=Number(process.env.WISE_FUZZ_SEED || 20261223)>>>0; const initialSeed=seed;
const count=Number(process.env.WISE_FUZZ_CASES || 5000);
function rnd(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n}
const base='{"id":"fuzz","method":"health.check","params":{"data":[1,true,null,"x"]}}';
const chars='{}[]:,"\\0123456789-+.eE abcdefnrtu';
const cases=[];
for(let i=0;i<count;i++){let s=base;const edits=1+rnd(5);for(let j=0;j<edits;j++){const pos=rnd(s.length+1);switch(rnd(3)){case 0:s=s.slice(0,pos)+chars[rnd(chars.length)]+s.slice(pos);break;case 1:if(pos<s.length)s=s.slice(0,pos)+s.slice(pos+1);break;case 2:if(pos<s.length)s=s.slice(0,pos)+chars[rnd(chars.length)]+s.slice(pos+1)}}cases.push(s)}
const r=spawnSync(path.resolve(__dirname,'../build/wise-server'),[],{input:cases.join('\n')+'\n',encoding:'utf8',timeout:120000,maxBuffer:16*1024*1024});assert.equal(r.status,0,r.stderr||String(r.error));const out=r.stdout.trim().split('\n');assert.equal(out.length,count);
let malformed=0,accepted=0;
for(let i=0;i<count;i++){let parsed;try{parsed=JSON.parse(cases[i])}catch{malformed++;assert.equal(JSON.parse(out[i]).ok,false,`malformed case ${i}: ${cases[i]}`);continue} const response=JSON.parse(out[i]);if(response.ok){accepted++;assert.equal(parsed.method,'health.check');assert.equal(typeof parsed.id,'string');assert.equal(response.id,parsed.id);assert.ok(parsed.params && typeof parsed.params==='object'&&!Array.isArray(parsed.params))}}
console.log(JSON.stringify({seed:initialSeed,cases:count,malformed,accepted,status:'PASS'}));
