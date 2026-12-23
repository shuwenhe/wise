const assert=require('node:assert/strict');const {spawnSync}=require('node:child_process');const path=require('node:path');
const bin=path.resolve(__dirname,'../../build/finance-decimal');
const input=['150000.00 90000.00','0.01 0.02','999999999999999999.99 0.01','1.00 1.00','1.001 0.00','1e2 2.00'].join('\n')+'\n';
const r=spawnSync(bin,[],{input,encoding:'utf8',timeout:10000});assert.equal(r.status,0,r.stderr||r.error?.message);assert.deepEqual(r.stdout.trim().split('\n'),['60000.00','-0.01','999999999999999999.98','0.00','error','error']);console.log('S decimal subtraction: PASS');
let seed=1009;const cases=[];function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return BigInt(seed)*1000000007n+BigInt((seed>>>8)%1000000)}
function money(v){return `${v/100n}.${(v%100n).toString().padStart(2,'0')}`}
const expected=[];for(let i=0;i<500;i++){const a=random(),b=random();cases.push(`${money(a)} ${money(b)}`);const difference=a-b;expected.push((difference<0n?'-':'')+money(difference<0n?-difference:difference))}
const result=spawnSync(bin,[],{input:cases.join('\n')+'\n',encoding:'utf8',timeout:15000});assert.equal(result.status,0);assert.deepEqual(result.stdout.trim().split('\n'),expected);console.log('S decimal subtraction differential: PASS (500 cases)');
