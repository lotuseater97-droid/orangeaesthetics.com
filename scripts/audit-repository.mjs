#!/usr/bin/env node
// Read-only repository-wide machine scan. Semantic line review is separate.
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const digest=b=>createHash('sha256').update(b).digest('hex');
export const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
export const linesOf=s=>s.length? s.replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n$/,'').split('\n'): [];
export function inspectText(path,bytes){
 const source=new TextDecoder('utf-8',{fatal:true}).decode(bytes),lines=linesOf(source),markers=[];
 for(let i=0;i<lines.length;i++){const s=lines[i];for(const [kind,re] of [['todo',/\b(?:TODO|FIXME|XXX)\b/],['stub',/\b(?:not implemented|not deployed|prototype only|mock only)\b/i],['unsafe-dynamic-code',/\b(?:eval|new Function)\s*\(/],['unsafe-html',/\.innerHTML\s*=|\.outerHTML\s*=/],['clinical-expiry-review',/expires_at|expirationApproved|same_bag_same_line|clinicalClearance/],['credential-review',/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:sk_live_|rk_live_)[A-Za-z0-9]{12,}|\bghp_[A-Za-z0-9]{30,}/]])if(re.test(s))markers.push({line:i+1,kind});}
 const errors=[];if(path.endsWith('.json'))try{JSON.parse(source)}catch{errors.push('invalid JSON')};if(source.includes('\0'))errors.push('NUL in text');
 return {path,sha256:digest(bytes),blob:gitBlob(bytes),bytes:bytes.length,lines:lines.length,markers,errors};
}
export function scanRepository(root,{syntax=false}={}){
 const files=execFileSync('git',['ls-files','-z'],{cwd:root,maxBuffer:8*1024*1024}).toString().split('\0').filter(Boolean).sort();
 const report=[];for(const path of files){const f=resolve(root,path);if(!f.startsWith(resolve(root)+sep))throw Error('unsafe tracked path');if(!existsSync(f)){report.push({path,errors:['tracked file missing']});continue;}
 const bytes=readFileSync(f);let item;try{item=inspectText(path,bytes)}catch{item={path,bytes:bytes.length,sha256:digest(bytes),blob:gitBlob(bytes),lines:null,markers:[],errors:[],binary:true}};if(syntax&&!item.binary&&/\.(mjs|js)$/.test(path)){const r=spawnSync(process.execPath,['--check',f],{cwd:root,encoding:'utf8',timeout:15000});if(r.status!==0)item.errors.push('JavaScript syntax check failed');}report.push(item);}
 return {scope:'machine inspection, not semantic or live verification',files:report.length,text_files:report.filter(r=>Number.isInteger(r.lines)).length,lines:report.reduce((n,r)=>n+(r.lines??0),0),errors:report.flatMap(r=>(r.errors??[]).map(e=>({path:r.path,error:e}))),report};
}
export function validateCoverage(evidence,expected,read){
 if(!evidence||typeof evidence!=='object'||evidence.task_id!==expected.task_id||!/^([a-f0-9]{40})$/.test(evidence.reviewed_commit??'')||!Array.isArray(evidence.files)||!Array.isArray(evidence.findings))throw Error('invalid audit evidence envelope');
 const want=[...expected.scope].sort(),got=evidence.files.map(f=>f.path).sort();if(JSON.stringify(want)!==JSON.stringify(got))throw Error('incomplete audit file coverage');
 for(const f of evidence.files){const bytes=read(f.path),source=new TextDecoder('utf-8',{fatal:true}).decode(bytes),count=linesOf(source).length;if(f.sha256!==digest(bytes)||f.blob!==gitBlob(bytes)||f.line_count!==count||!Array.isArray(f.ranges))throw Error('audit evidence does not match actual file: '+f.path);let next=1;for(const r of f.ranges){if(r.start!==next||!Number.isInteger(r.end)||r.end<r.start||r.end>count||typeof r.observation!=='string'||r.observation.trim().length<12)throw Error('invalid audit range: '+f.path);next=r.end+1;}if(next!==count+1)throw Error('unreviewed lines: '+f.path);}
 for(const f of evidence.findings){if(!want.includes(f.path)||!Number.isInteger(f.line)||f.line<1||f.line>linesOf(new TextDecoder('utf-8',{fatal:true}).decode(read(f.path))).length||!['blocking','major','moderate','minor','observation'].includes(f.severity)||typeof f.observation!=='string'||!f.observation.trim()||typeof f.remediation!=='string'||!f.remediation.trim())throw Error('invalid finding');}
 return true;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){const out=scanRepository(process.cwd(),{syntax:process.argv.includes('--syntax')});console.log(JSON.stringify(out,null,2));if(out.errors.length)process.exitCode=1;}
