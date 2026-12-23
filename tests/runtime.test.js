const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const path = require('node:path');
const binary = path.resolve(__dirname, '../build/wise-server');
const requests = Array.from({length:100}, (_, i) => JSON.stringify({id:`req-${i}`,method:'health.check',params:{}}));
const run = spawnSync(binary, [], {input: requests.join('\n')+'\n{bad\n'+requests[0]+'\n', encoding:'utf8', timeout:10000});
assert.equal(run.status,0,run.stderr);
const lines = run.stdout.trim().split('\n').map(JSON.parse);
assert.equal(lines.length,102);
for (let i=0;i<100;i++) { assert.equal(lines[i].id,`req-${i}`); assert.equal(lines[i].ok,true); assert.equal(lines[i].result.runtime,'S'); }
assert.equal(lines[100].ok,false);
assert.equal(lines[101].id,'req-0');
assert.ok(lines[0].result.process_instance_id);
assert.ok(lines[0].result.build_version);
assert.equal(lines[0].result.process_instance_id,lines[99].result.process_instance_id);
console.log('runtime NDJSON: PASS');
const edgeInput = [
  '{"id":"\\u12","method":"health.check","params":{}}',
  '{"id":"x","method":"health.check","params":{},}',
  '{"id":"x","method":"other","params":{}}',
  'x'.repeat(8193),
  '{"id":"after","method":"health.check","params":{}}'
].join('\n')+'\n';
const edge = spawnSync(binary,[],{input:edgeInput,encoding:'utf8',timeout:10000});
assert.equal(edge.status,0,edge.stderr);
const items = edge.stdout.trim().split('\n').map(JSON.parse);
assert.equal(items.length,5);
assert.equal(items[0].ok,false);
assert.equal(items[1].ok,false);
assert.equal(items[2].error,'method_not_found');
assert.equal(items[3].error,'request_too_large');
assert.equal(items[4].id,'after');
console.log('malformed and size recovery: PASS');
const invalidUtf8 = spawnSync(binary,[],{input:Buffer.concat([Buffer.from('{"id":"'),Buffer.from([0xff]),Buffer.from('","method":"health.check","params":{}}\n')]),timeout:10000});
assert.equal(invalidUtf8.status,0);
assert.equal(JSON.parse(invalidUtf8.stdout.toString()).ok,false);
console.log('invalid UTF-8 rejection: PASS');
