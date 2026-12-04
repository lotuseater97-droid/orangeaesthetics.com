import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {scanRepository,inspectText,validateCoverage,digest,gitBlob} from '../../scripts/audit-repository.mjs';
import {readPlan,prepareNext,validateReviewSnapshot,validateExecutionOrder,validateTaskFiles} from '../../scripts/validate-completion-plan.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
test('repository-wide machine scan reads tracked text and validates JSON/syntax',()=>{const r=scanRepository(root,{syntax:true});assert.ok(r.files>=315);assert.ok(r.lines>1000);assert.deepEqual(r.errors,[]);console.log('Repository machine scan:',r.files,'tracked files,',r.text_files,'text files,',r.lines,'lines; semantic review is separate');});
test('all nonhuman tasks have valid exact-artifact profiles and dependencies',()=>{const p=readPlan(root);assert.ok(p.profiles.length>1);assert.ok(p.prefix.length>=97);assert.equal(p.inv.file_count,315);assert.ok(p.reg.tasks.filter(t=>t.kind==='human_gate').every(t=>!p.prefix.includes(t.task_id)));for(const f of p.inv.files)assert.ok(existsSync(resolve(root,f.path)),'baseline path removed without disposition: '+f.path);});
test('wave preparation refuses unverified or mismatched predecessor',()=>{const p=readPlan(root);assert.throws(()=>prepareNext(root,{...p.cp,state:'pending_verification'}));assert.throws(()=>prepareNext(root,{...p.cp,state:'verified',sequence:p.cp.sequence+1}));const next=prepareNext(root,{...p.cp,state:'verified'});if(p.cp.sequence<p.prefix.length)assert.equal(next.order.task.task_id,p.prefix[p.cp.sequence]);else assert.equal(next.status,'development_complete');});
test('line scanner emits locations, never credential values; rejects invalid JSON',()=>{const b=Buffer.from('TODO\nconst x=1;\n');const r=inspectText('sample.mjs',b);assert.equal(r.lines,2);assert.deepEqual(r.markers,[{line:1,kind:'todo'}]);assert.equal(r.sha256,digest(b));assert.ok(inspectText('bad.json',Buffer.from('{')).errors.length);});
test('audit coverage rejects gaps, altered bytes and invalid findings',()=>{const b=Buffer.from('first\nsecond\nthird\n'),task={task_id:'OA-R99',scope:['x.mjs']},file={path:'x.mjs',sha256:digest(b),blob:gitBlob(b),line_count:3,ranges:[{start:1,end:3,observation:'Reviewed all three sample lines.'}]},e={task_id:task.task_id,reviewed_commit:'a'.repeat(40),files:[file],findings:[]};assert.equal(validateCoverage(e,task,()=>b),true);assert.throws(()=>validateCoverage({...e,files:[{...file,ranges:[{start:2,end:3,observation:'Gap in first line.'}]}]},task,()=>b));assert.throws(()=>validateCoverage(e,task,()=>Buffer.from('changed')));assert.throws(()=>validateCoverage({...e,findings:[{path:'x.mjs',line:99,severity:'major',observation:'Invalid line',remediation:'OA-S01'}]},task,()=>b));});

test('semantic audit validates immutable predecessor even when checkpoint and successor order advance',()=>{
 const cpPath='app/governance/auto-continue/CHECKPOINT.json',orderPath='app/governance/auto-continue/NEXT_WORK_ORDER.json';
 const identity={project:'Example',repo:'o/r',ref:'main',governance:'a'.repeat(40)};
 const prior={...identity,sequence:4,completed:['a','b','c','d'],state:'pending_verification'};
 const current={...identity,sequence:5,completed:[...prior.completed,'OA-R99'],state:'pending_verification'};
 const task={task_id:'OA-R99',work_order:'WO-OA-R99',dependencies:[],acceptance:['Inspect actual source']};
 const rawPrior=Buffer.from(JSON.stringify(prior)),oldOrder=Buffer.from(JSON.stringify({schema_version:1,status:'ready',previous_checkpoint_blob:gitBlob(rawPrior),task:{...identity,...task,sequence:5}}));
 const original=new Map([[cpPath,rawPrior],[orderPath,oldOrder],['source.mjs',Buffer.from('export const x=1;\n')]]);
 const now=new Map(original);now.set(cpPath,Buffer.from(JSON.stringify(current)));now.set(orderPath,Buffer.from('{"status":"successor changed"}'));
 const row={task_id:task.task_id,scope:[...original.keys()]};
 const evidence={task_id:task.task_id,reviewed_commit:'b'.repeat(40),files:[...original].map(([path,bytes])=>({path,sha256:digest(bytes),blob:gitBlob(bytes),line_count:1,ranges:[{start:1,end:1,observation:'Reviewed the actual source line.'}]})),findings:[]};
 assert.equal(validateReviewSnapshot(evidence,row,current,task,p=>original.get(p),p=>now.get(p)),true);
 now.set('source.mjs',Buffer.from('changed'));
 assert.throws(()=>validateReviewSnapshot(evidence,row,current,task,p=>original.get(p),p=>now.get(p)),/reviewed source changed/);
 assert.throws(()=>validateReviewSnapshot(evidence,row,{...current,sequence:6},task,p=>original.get(p),p=>now.get(p)),/not the actual task predecessor/);
});

test('post-baseline review inventory covers every additional blob at the exact prep snapshot',()=>{
 const supplement=JSON.parse(readFileSync(resolve(root,'app/governance/POST-BASELINE-REVIEW.json')));
 const p=readPlan(root);
 assert.equal(supplement.schema_version,1);
 assert.equal(supplement.baseline_count,p.inv.file_count);
 assert.match(supplement.snapshot_commit,/^[a-f0-9]{40}$/);
 const prior=new Set(p.inv.files.map(f=>f.path));
 const entries=execFileSync('git',['ls-tree','-r','-l','-z',supplement.snapshot_commit],{cwd:root,maxBuffer:8*1024*1024}).toString().split('\0').filter(Boolean).map(entry=>{
   const tab=entry.indexOf('\t'), [mode,type,blob,size]=entry.slice(0,tab).trim().split(/\s+/);
   assert.equal(type,'blob');
   assert.match(mode,/^(100644|100755|120000)$/);
   return {path:entry.slice(tab+1),blob,bytes:Number(size)};
 });
 assert.equal(entries.length,supplement.snapshot_count);
 assert.ok([...prior].every(path=>entries.some(e=>e.path===path)));
 const expected=entries.filter(e=>!prior.has(e.path)).sort((a,b)=>a.path.localeCompare(b.path));
 const actual=supplement.files.map(({path,blob,bytes})=>({path,blob,bytes})).sort((a,b)=>a.path.localeCompare(b.path));
 assert.equal(actual.length,supplement.post_baseline_count);
 assert.deepEqual(actual,expected);
 const nonhuman=new Set(p.reg.tasks.filter(t=>t.kind!=='human_gate').map(t=>t.task_id));
 for(const f of supplement.files){
   assert.ok(Array.isArray(f.review_tasks)&&f.review_tasks.includes('OA-I06'));
   assert.ok(f.review_tasks.every(id=>nonhuman.has(id)));
 }
});

test('reconciled registry provisions foundations before consumers and rejects future file dependencies',()=>{
 const p=readPlan(root),pos=id=>p.prefix.indexOf('OA-'+id);
 for(const [a,b] of [['B01','B02'],['B02','B03'],['B03','A06'],['B05','B06'],['B06','S02'],['G03','E08'],['B14','C01']])assert.ok(pos(a)>=0&&pos(a)<pos(b),a+' must precede '+b);
 assert.equal(p.prefix.length,157);
 const broken=structuredClone(p.reg), row=broken.tasks.find(t=>t.task_id==='OA-A01');
 row.scope.push('app/no-such-future-file.mjs');
 const initial=execFileSync('git',['ls-tree','-r','--name-only','-z',p.reg.execution_contract.prep_snapshot],{cwd:root}).toString().split('\0').filter(Boolean);
 assert.throws(()=>validateExecutionOrder(broken,initial),/missing or future prerequisite/);
});
test('exact source evidence accepts already correct existing deliverable and rejects false progress/out-of-scope edits',()=>{
 const source='app/lib/existing.mjs',fresh='app/tests/oa-t01.test.mjs',recordPath='app/governance/build-records/OA-T01.md';
 const before=new Map([[source,Buffer.from('export const ready=true;')]]),after=new Map([...before,[fresh,Buffer.from('regression fixture')]]),hash=b=>b?'sha256:'+digest(b):null;
 const read=(m,p)=>m.get(p)??null;
 const scope='Execution baseline: '+'a'.repeat(40)+'\nScoped real test.';
 const evidence=[source,fresh].map(path=>({path,before:hash(read(before,path)),after:hash(read(after,path)),observation:'Specific observed acceptance behavior.'}));
 const row={task_id:'OA-T01',kind:'engineering',deliverables:[source,fresh],write_paths:[source,fresh]};
 const profile={artifacts:{test:fresh}},task={artifacts:['test']},receipt={artifacts:[{id:'test',before:null,after:hash(after.get(fresh))}]};
 const changed=[fresh,recordPath,'app/governance/auto-continue/CHECKPOINT.json','app/governance/auto-continue/PROGRESS_RECEIPT.json'];
 const args={row,profile,task,receipt,record:scope+'\nExecution evidence: '+JSON.stringify(evidence),scopeRecord:scope,changed,readBefore:p=>read(before,p),readAfter:p=>read(after,p)};
 assert.equal(validateTaskFiles(args),true);
 assert.throws(()=>validateTaskFiles({...args,changed:[...changed,'AGENTS.md']}),/unapproved changed task path/);
 assert.throws(()=>validateTaskFiles({...args,scopeRecord:null}),/scope must be saved/);
 assert.throws(()=>validateTaskFiles({...args,receipt:{artifacts:[{...receipt.artifacts[0],before:'sha256:'+'a'.repeat(64)}]}}),/receipt predecessor/);
 assert.throws(()=>validateTaskFiles({...args,record:scope+'\nExecution evidence: '+JSON.stringify(evidence.slice(1))}),/incomplete task file evidence/);
 assert.throws(()=>validateTaskFiles({...args,readAfter:p=>p===source?null:read(after,p)}),/missing actual deliverable/);
});
