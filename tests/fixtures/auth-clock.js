'use strict';
const fs=require('node:fs');
const file=process.env.WISE_TEST_CLOCK_FILE;
if(file) Date.now=()=>Number(fs.readFileSync(file,'utf8'));
