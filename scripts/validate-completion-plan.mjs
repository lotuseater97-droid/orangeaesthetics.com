#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {gitBlob,digest,validateCoverage} from './audit-repository.mjs';
const ac='app/governance/auto-continue';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const check=(value,msg)=>{if(!value)throw Error(msg)};
const keys=['project','repo','ref','governance'];
const sameIdentity=(a,b)=>keys.every(k=>a[k]===b[k]);
// Review immutable pre-task bytes, not the changing checkpoint/order in the completion commit.
export function validateReviewSnapshot(evidence,row,current,task,readAt,readNow){
 const checkpointPath=ac+'/CHECKPOINT.json',orderPath=ac+'/NEXT_WORK_ORDER.json';
 const beforeBytes=readAt(checkpointPath),before=JSON.parse(beforeBytes),order=JSON.parse(readAt(orderPath));
 check(sameIdentity(before,current)&&['verified','pending_verification'].includes(before.state)&&before.sequence===current.sequence-1&&equal(before.completed,current.completed.slice(0,-1)),'review snapshot is not the actual task predecessor');
 check(order.schema_version===1&&order.status==='ready'&&order.previous_checkpoint_blob===gitBlob(beforeBytes)&&sameIdentity(order.task??{},current)&&order.task.task_id===task.task_id&&order.task.sequence===current.sequence&&order.task.work_order===task.work_order&&equal(order.task.dependencies,task.dependencies)&&equal(order.task.acceptance,task.acceptance),'review snapshot lacks the bound ready order');
 validateCoverage(evidence,row,readAt);
 for(const path of row.scope){if(path!==checkpointPath&&path!==orderPath)check(digest(readAt(path))===digest(readNow(path)),'reviewed source changed before acceptance: '+path);}
 return true;
}
export function readPlan(root){
 const read=p=>readFileSync(resolve(root,p)),json=p=>JSON.parse(read(p));
 const reg=json('app/governance/BUILD-REGISTRY.json'),inv=json('app/governance/AUDIT-BASELINE.json'),gov=read('AGENTS.md'),bootBytes=read(ac+'/BOOTSTRAP.json'),boot=JSON.parse(bootBytes),cp=json(ac+'/CHECKPOINT.json');
 const all=reg.tasks.filter(t=>t.kind!=='human_gate'),ids=new Set(all.map(t=>t.task_id)),seen=new Set(),profiles=[];
 check(ids.size===all.length,'duplicate development task');
 check(inv.files.length===inv.file_count&&new Set(inv.files.map(f=>f.path)).size===inv.file_count,'invalid inventory');
 for(const f of inv.files){const t=all.find(t=>t.task_id===f.review_task);check(t?.kind==='audit'&&t.scope.includes(f.path),'unassigned baseline file '+f.path);}
 check(gov.toString().includes(gitBlob(read('app/governance/BUILD-REGISTRY.json')))&&gov.toString().includes(gitBlob(read('app/governance/AUDIT-BASELINE.json'))),'governance pin mismatch');
 check(boot.sequence===0&&boot.state==='verified'&&equal(boot.completed,[])&&boot.governance===gitBlob(gov),'invalid bootstrap');
 for(const wave of reg.waves){const c=json(wave.config);check(c.schema_version===1&&sameIdentity(c.identity,boot)&&c.initial_checkpoint_blob===gitBlob(bootBytes),'profile identity or bootstrap mismatch '+wave.id);
 check(c.governance_path==='AGENTS.md'&&c.checkpoint_path===ac+'/CHECKPOINT.json'&&c.receipt_path===ac+'/PROGRESS_RECEIPT.json'&&c.work_order_path===ac+'/NEXT_WORK_ORDER.json'&&equal(c.required_workflows,[428259083]),'control path or CI mismatch');
 const paths=Object.values(c.artifacts);check(paths.length>0&&paths.length<=28&&new Set(paths).size===paths.length&&equal(paths,wave.artifact_paths),'artifact limit or path mismatch');
 check(equal(c.tasks.map(t=>t.task_id),wave.tasks),'wave order mismatch');
 for(const t of c.tasks){const r=all.find(x=>x.task_id===t.task_id);check(r&&!seen.has(t.task_id)&&r.wave===wave.id&&equal(t.dependencies,r.dependencies)&&equal(t.acceptance,r.acceptance)&&t.work_order===r.work_order,'unauthorized or duplicate task '+t.task_id);check(t.dependencies.every(d=>seen.has(d)),'invalid dependency ordering '+t.task_id);check(equal(t.artifacts.map(k=>c.artifacts[k]),r.artifacts),'artifact mismatch '+t.task_id);check(r.artifacts.every(p=>!p.startsWith('/')&&!p.split('/').includes('..')&&!['AGENTS.md','app/governance/BUILD-REGISTRY.json','app/governance/AUDIT-BASELINE.json',ac+'/CHECKPOINT.json',ac+'/NEXT_WORK_ORDER.json',ac+'/PROGRESS_RECEIPT.json'].includes(p)),'protected artifact');seen.add(t.task_id);}profiles.push(c);}
 check(seen.size===ids.size&&[...ids].every(x=>seen.has(x)),'unconfigured development tasks');
 check(equal(json(ac+'/PROJECT_CONFIG.json'),profiles[0]),'initial profile mismatch');
 check(sameIdentity(cp,boot)&&['verified','pending_verification'].includes(cp.state)&&Number.isInteger(cp.sequence)&&cp.sequence===cp.completed.length&&new Set(cp.completed).size===cp.completed.length,'checkpoint mismatch');
 const prefix=profiles.flatMap(c=>c.tasks.map(t=>t.task_id));check(equal(cp.completed,prefix.slice(0,cp.sequence)),'checkpoint not a valid approved prefix');
 const order=json(ac+'/NEXT_WORK_ORDER.json');check(order.schema_version===1&&['ready','draft'].includes(order.status)&&/^[a-f0-9]{40}$/.test(order.previous_checkpoint_blob),'invalid order envelope');
 if(order.task!==null){const o=order.task,task=profiles.flatMap(c=>c.tasks).find(t=>t.task_id===o.task_id);check(task&&sameIdentity(o,boot)&&equal(o.dependencies,task.dependencies)&&equal(o.acceptance,task.acceptance)&&o.work_order===task.work_order,'invalid order task');if(!cp.completed.includes(o.task_id)&&order.status==='ready')check(o.task_id===prefix[cp.sequence]&&o.sequence===cp.sequence+1&&order.previous_checkpoint_blob===gitBlob(read(ac+'/CHECKPOINT.json')),'unbound ready order');}else check(order.status==='draft','ready order missing task');
 if(cp.sequence>0){const receipt=json(ac+'/PROGRESS_RECEIPT.json'),id=cp.completed.at(-1),profile=profiles.find(c=>c.tasks.some(t=>t.task_id===id)),task=profile.tasks.find(t=>t.task_id===id),r=all.find(t=>t.task_id===id);check(sameIdentity(receipt,boot)&&receipt.task_id===id&&receipt.sequence===cp.sequence&&receipt.work_order===task.work_order,'receipt identity mismatch');check(Array.isArray(receipt.artifacts)&&receipt.artifacts.length===task.artifacts.length&&new Set(receipt.artifacts.map(a=>a.id)).size===task.artifacts.length,'receipt artifact set mismatch');
 for(const a of receipt.artifacts){check(task.artifacts.includes(a.id)&&a.after==='sha256:'+digest(read(profile.artifacts[a.id]))&&a.before!==a.after&&(a.before===null||/^sha256:[a-f0-9]{64}$/.test(a.before)),'receipt does not match real artifact '+a.id);}
 if(/^OA-R\d+$/.test(id)){
 const evidence=json(r.artifacts[0]),sha=evidence.reviewed_commit;
 check(typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha),'invalid reviewed SHA');
 // CI needs full history, so a missing/unrelated commit fails closed.
 execFileSync('git',['merge-base','--is-ancestor',sha,'HEAD'],{cwd:root,stdio:'pipe'});
 const readAt=p=>execFileSync('git',['show',sha+':'+p],{cwd:root,maxBuffer:4*1024*1024});
 validateReviewSnapshot(evidence,r,cp,task,readAt,read);
 }}
 return {reg,inv,boot,cp,profiles,prefix,read};
}
export function prepareNext(root,verifiedLocal){const p=readPlan(root);check(verifiedLocal.state==='verified'&&sameIdentity(verifiedLocal,p.cp)&&verifiedLocal.sequence===p.cp.sequence&&equal(verifiedLocal.completed,p.cp.completed),'independently verified local predecessor does not match remote checkout');const next=p.prefix[p.cp.sequence];if(!next)return {status:'development_complete',human_gates:p.reg.tasks.filter(t=>t.kind==='human_gate').map(t=>t.task_id)};const profile=p.profiles.find(c=>c.tasks.some(t=>t.task_id===next)),task=profile.tasks.find(t=>t.task_id===next);check(task.dependencies.every(d=>verifiedLocal.completed.includes(d)),'dependencies not verified');const {artifacts,...contract}=task;return {status:'prepared_not_published',profile,order:{schema_version:1,status:'ready',previous_checkpoint_blob:gitBlob(p.read(ac+'/CHECKPOINT.json')),task:{...profile.identity,...contract,sequence:p.cp.sequence+1}}};}
