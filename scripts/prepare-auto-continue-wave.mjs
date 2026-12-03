#!/usr/bin/env node
// Prepare only; never change Git refs, host checkpoint or publication records.
import {readFileSync} from 'node:fs';
import {prepareNext} from './validate-completion-plan.mjs';
const path=process.argv[2];if(!path)throw Error('Usage: node scripts/prepare-auto-continue-wave.mjs <actual host verified checkpoint.json>');const result=prepareNext(process.cwd(),JSON.parse(readFileSync(path,'utf8')));console.log(JSON.stringify(result,null,2));
