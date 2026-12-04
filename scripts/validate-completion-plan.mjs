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

const controls=[ac+'/CHECKPOINT.json',ac+'/PROGRESS_RECEIPT.json'];
const revision=b=>b===null?null:'sha256:'+digest(b);
const validPath=p=>typeof p==='string'&&p.length>0&&!p.startsWith('/')&&!p.includes('\\')&&!p.split('/').some(x=>x==='..'||x===''||x==='.');
const protectedPath=p=>['AGENTS.md','MASTER-PLAN.md','WORK-ORDER.md','app/governance/BUILD-REGISTRY.json','app/governance/AUDIT-BASELINE.json','app/governance/PROJECT-MANIFEST.json','app/governance/POST-BASELINE-REVIEW.json','scripts/validate-completion-plan.mjs','scripts/audit-repository.mjs','app/tests/repository-audit.test.mjs','.github/workflows/deploy-cloudflare.yml'].includes(p)||p.startsWith(ac+'/')||p.startsWith('app/migrations/');
const execLine=(record,prefix)=>{const hits=record.split(/\r?\n/).filter(x=>x.startsWith(prefix));check(hits.length===1,'missing or duplicate '+prefix);return hits[0].slice(prefix.length)};
export function validateTaskFiles({row,profile,task,receipt,record,scopeRecord,changed,readBefore,readAfter}){
 const recordPath='app/governance/build-records/'+row.task_id+'.md';
 const allowed=new Set([...row.write_paths,recordPath,...controls]);
 check(changed.includes(recordPath)&&controls.every(p=>changed.includes(p)),'missing atomic task records');
 check(changed.every(p=>allowed.has(p)),'unapproved changed task path');
 check(scopeRecord!==null&&scopeRecord!==record,'scope must be saved before implementation');
 check(execLine(scopeRecord,'Execution baseline: ')===execLine(record,'Execution baseline: '),'scope baseline changed');
 check(!scopeRecord.split(/\r?\n/).some(x=>x.startsWith('Execution evidence: ')),'scope must precede final evidence');
 for(const a of receipt.artifacts){const path=profile.artifacts[a.id];check(task.artifacts.includes(a.id)&&revision(readBefore(path))===a.before&&revision(readAfter(path))===a.after&&a.before!==a.after,'receipt predecessor or output bytes mismatch: '+path);}
 for(const p of row.deliverables)check(readAfter(p)!==null,'missing actual deliverable '+p);
 if(row.kind==='engineering'){
  const evidence=JSON.parse(execLine(record,'Execution evidence: '));
  const expected=[...new Set([...row.deliverables,...changed.filter(p=>row.write_paths.includes(p))])].sort();
  check(Array.isArray(evidence)&&equal(evidence.map(e=>e.path).sort(),expected),'incomplete task file evidence');
  for(const e of evidence){check(e.before===revision(readBefore(e.path))&&e.after===revision(readAfter(e.path))&&typeof e.observation==='string'&&e.observation.trim().length>=12,'invalid file evidence '+e.path);}
 }
 return true;
}
function verifyCompletedTask(root,row,profile,task,receipt,current){
 const git=args=>execFileSync('git',args,{cwd:root,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
 const text=args=>git(args).toString().trim();
 const at=(sha,p)=>git(['ls-tree','-z',sha,'--',p]).length?git(['show',sha+':'+p]):null;
 const last=text(['log','-1','--format=%H','HEAD','--',ac+'/PROGRESS_RECEIPT.json']);
 check(/^[a-f0-9]{40}$/.test(last),'no committed receipt');
 const recordPath='app/governance/build-records/'+row.task_id+'.md',record=at(last,recordPath);
 check(record!==null,'missing final Build Record');
 const baseline=execLine(record.toString(),'Execution baseline: ');
 check(/^[a-f0-9]{40}$/.test(baseline),'invalid execution baseline');
 git(['merge-base','--is-ancestor',baseline,last]);
 check(text(['log','-1','--format=%H',baseline,'--',ac+'/NEXT_WORK_ORDER.json'])===baseline,'baseline is not ready-order publication commit');
 const priorBytes=at(baseline,ac+'/CHECKPOINT.json'),prior=JSON.parse(priorBytes),order=JSON.parse(at(baseline,ac+'/NEXT_WORK_ORDER.json'));
 check(sameIdentity(prior,current)&&['verified','pending_verification'].includes(prior.state)&&prior.sequence===current.sequence-1&&equal(prior.completed,current.completed.slice(0,-1)),'task baseline predecessor mismatch');
 check(order.schema_version===1&&order.status==='ready'&&order.previous_checkpoint_blob===gitBlob(priorBytes)&&sameIdentity(order.task??{},current)&&order.task.task_id===task.task_id&&order.task.sequence===current.sequence&&order.task.work_order===task.work_order&&equal(order.task.dependencies,task.dependencies)&&equal(order.task.acceptance,task.acceptance),'task baseline lacks bound ready order');
 check(equal(JSON.parse(at(last,ac+'/PROGRESS_RECEIPT.json')),receipt),'receipt is not exact committed receipt');
 const committed=JSON.parse(at(last,ac+'/CHECKPOINT.json'));
 check(sameIdentity(committed,current)&&committed.state==='pending_verification'&&committed.sequence===current.sequence&&equal(committed.completed,current.completed),'completion must commit pending checkpoint');
 const scopeCommit=text(['log','--reverse','--format=%H',baseline+'..'+last,'--',recordPath]).split('\n')[0];
 check(/^[a-f0-9]{40}$/.test(scopeCommit)&&scopeCommit!==last,'missing separate scope commit');
 check(text(['rev-parse',scopeCommit+'^'])===baseline,'scope must be first commit after ready order');
 const scoped=git(['diff','--name-only','-z',baseline,scopeCommit]).toString().split('\0').filter(Boolean);
 check(equal(scoped,[recordPath]),'scope commit must contain only the task Build Record');
 const scope=at(scopeCommit,recordPath);
 check(at(last,ac+'/NEXT_WORK_ORDER.json').equals(at(baseline,ac+'/NEXT_WORK_ORDER.json')),'worker changed ready order before independent verification');
 const changed=git(['diff','--name-only','-z',baseline,last]).toString().split('\0').filter(Boolean);
 validateTaskFiles({row,profile,task,receipt,record:record.toString(),scopeRecord:scope===null?null:scope.toString(),changed,readBefore:p=>at(baseline,p),readAfter:p=>at(last,p)});
}
export function validateExecutionOrder(reg,initialPaths){
 const available=new Set(initialPaths),seen=new Set(),all=reg.tasks.filter(t=>t.kind!=='human_gate'),by=new Map(all.map(t=>[t.task_id,t]));
 for(const wave of reg.waves)for(const id of wave.tasks){
  const t=by.get(id);
  check(t&&!seen.has(id)&&t.dependencies.every(d=>seen.has(d)),'execution order dependency mismatch: '+id);
  check(Array.isArray(t.deliverables)&&t.deliverables.length>0&&new Set(t.deliverables).size===t.deliverables.length&&Array.isArray(t.write_paths)&&new Set(t.write_paths).size===t.write_paths.length,'invalid exact task paths: '+id);
  check(t.write_paths.every(p=>validPath(p)&&!protectedPath(p))&&t.deliverables.every(p=>t.write_paths.includes(p))&&t.artifacts.every(p=>t.deliverables.includes(p)),'invalid permitted path: '+id);
  check(t.write_paths.every(p=>available.has(p)||t.deliverables.includes(p)||p==='app/db/migrations/'+id.toLowerCase()+'.sql'),'unowned future write path: '+id);
  if(t.kind==='engineering'){
   const required=t.deliverables.filter(p=>!available.has(p));
   check(equal(required,t.artifacts)&&required.includes('app/tests/'+id.toLowerCase()+'.test.mjs'),'required source and regression pins mismatch: '+id);
  }else check(equal(t.artifacts,t.deliverables)&&equal(t.write_paths,t.deliverables),'audit changed path scope mismatch: '+id);
  for(const p of t.deliverables)available.add(p);
  for(const p of t.scope)if(/^[\w./-]+\.[a-z]+$/i.test(p))check(available.has(p),'missing or future prerequisite: '+id+' '+p);
  seen.add(id);
 }
 check(seen.size===all.length,'incomplete ordered task list');
 return true;
}

export function readPlan(root){
 const read=p=>readFileSync(resolve(root,p)),json=p=>JSON.parse(read(p));
 const reg=json('app/governance/BUILD-REGISTRY.json'),inv=json('app/governance/AUDIT-BASELINE.json'),gov=read('AGENTS.md'),bootBytes=read(ac+'/BOOTSTRAP.json'),boot=JSON.parse(bootBytes),cp=json(ac+'/CHECKPOINT.json');
 const all=reg.tasks.filter(t=>t.kind!=='human_gate'),ids=new Set(all.map(t=>t.task_id)),seen=new Set(),profiles=[];
 check(ids.size===all.length,'duplicate development task');
 check(reg.execution_contract?.revision==='prestart-reconciled-v3'&&/^[a-f0-9]{40}$/.test(reg.execution_contract.prep_snapshot),'missing execution revision');
 const initialPaths=execFileSync('git',['ls-tree','-r','--name-only','-z',reg.execution_contract.prep_snapshot],{cwd:root,maxBuffer:8*1024*1024}).toString().split('\0').filter(Boolean);
 validateExecutionOrder(reg,initialPaths);
 const manifest=json('app/governance/PROJECT-MANIFEST.json');
 check(manifest.governance.blob===gitBlob(gov)&&manifest.registry.blob===gitBlob(read('app/governance/BUILD-REGISTRY.json'))&&manifest.registry.task_count===reg.tasks.length&&manifest.execution.waves===reg.waves.length&&manifest.execution.nonhuman===all.length,'manifest and registry pin mismatch');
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
 verifyCompletedTask(root,r,profile,task,receipt,cp);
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
