#!/usr/bin/env node
'use strict';
const readline=require('node:readline');
let held;
readline.createInterface({input:process.stdin}).on('line', line=>{
 if(JSON.parse(line).id.startsWith('hold')){held=line;process.stderr.write('WORKER_HELD\n');return;}
 process.stderr.write('WORKER_EXECUTED '+JSON.parse(line).id+'\n');
 process.stdout.write(JSON.stringify({executed:JSON.parse(line).id})+'\n');
});
process.on('SIGUSR1',()=>{if(held){process.stdout.write(JSON.stringify({executed:JSON.parse(held).id})+'\n');held=null;}});
