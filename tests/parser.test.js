const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const bin=path.resolve(__dirname,'../build/wise-server');
const request=(id,params)=>JSON.stringify({id,method:'health.check',params});
const valid=['{"id":"integer-boundary","method":"health.check","params":{"min":-9223372036854775808,"max":9223372036854775807,"huge":18446744073709551616}}',request('quote"\\\n雪😀',{n:-9223372036854775808, big:9223372036854775807}),'{"id":"\\uD83D\\uDE00","method":"health.check","params":{"n":1e9999}}',request('zero',{a:[null,true,false,-0,1.5,1e20]})];
const invalid=['','{','[]','{"id":"x","method":"health.check","params":{},}','{"id":"x","method":"health.check","params":{"x":01}}','{"id":"x","method":"health.check","params":{"x":1e}}','{"id":"x","method":"health.check","params":{"x":"\\x"}}','{"id":"x","id":"y","method":"health.check","params":{}}','{"id":"x","method":"health.check","params":{}','{"id":"x","method":"health.check","params":{}}junk'];
const nested=n=>'{"id":"d","method":"health.check","params":{"x":'+'['.repeat(n)+'0'+']'.repeat(n)+'}}';
const sized=n=>'{"id":"x","method":"health.check","params":{"pad":"'+ 'a'.repeat(n) +'"}}';
let base=sized(0); const boundary=sized(8192-Buffer.byteLength(base)); assert.equal(Buffer.byteLength(boundary),8192);
const input=[...valid,...invalid,nested(30),nested(32),boundary,boundary+' ',request('after',{})];
const r=spawnSync(bin,[],{input:input.join('\n')+'\n',encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});assert.equal(r.status,0,r.stderr);
const output=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(output.length,input.length);
for(let i=0;i<valid.length;i++){assert.equal(output[i].ok,true);assert.equal(output[i].id,JSON.parse(valid[i]).id)}
for(let i=valid.length;i<valid.length+invalid.length;i++)assert.equal(output[i].ok,false,invalid[i]);
let o=valid.length+invalid.length; assert.equal(output[o++].ok,true); assert.equal(output[o++].ok,false);assert.equal(output[o++].ok,true);assert.equal(output[o++].error,'request_too_large');assert.equal(output[o].id,'after');
for(const bad of [[0xc0,0x80],[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],[0xe2,0x82]]) { const wire=Buffer.concat([Buffer.from('{"id":"'),Buffer.from(bad),Buffer.from('","method":"health.check","params":{}}\n')]); const x=spawnSync(bin,[],{input:wire,timeout:10000});assert.equal(x.status,0);assert.equal(JSON.parse(x.stdout.toString()).ok,false); }
console.log(`parser boundary cases: PASS (${input.length+4} cases)`);
const truncated=spawnSync(bin,[],{input:'{"id":"unfinished"',encoding:'utf8',timeout:10000});assert.equal(truncated.status,0);assert.equal(JSON.parse(truncated.stdout).error,'unterminated_request');
console.log('truncated final input: PASS');
