import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateIvSelection} from '../lib/iv-safety.mjs';
import {evaluateSameBag} from '../lib/same-bag-engine.mjs';
// Abstract synthetic evidence, not clinical policy.
const now='2026-12-10T00:00:00.000Z',before='2026-01-01T00:00:00.000Z',after='2027-01-01T00:00:00.000Z',version='test_version';
const ingredient=id=>({ingredientId:id,sourceSku:id+'_source',unit:'test_unit',concentrationUnit:'test_concentration',dose:1,concentration:1});
const approved=id=>({...ingredient(id),status:'approved',maxDose:1,minConcentration:1,maxConcentration:1,maxTotalDose:1,sourceReference:'test',reviewedBy:'test',effectiveDate:before,expiresAt:after});
const rule={a:'test_a',b:'test_b',status:'approved',administration:'same_bag_same_line',formulationVersion:version,diluentId:'test_carrier',minVolumeMl:1,maxVolumeMl:1,maxInfusionMinutes:1,maxHoldMinutes:1,sourceReference:'test',reviewedBy:'test',effectiveDate:before,expiresAt:after};
const f={id:'test_only',version,diluentId:'test_carrier',finalVolumeMl:1,infusionMinutes:1,holdMinutes:1,ingredients:[ingredient('test_a'),ingredient('test_b')]};
const p={status:'approved',administration:'same_bag_same_line',formulationVersion:version,approvedDiluents:['test_carrier'],maxFinalVolumeMl:1,maxInfusionMinutes:1,maxHoldMinutes:1,approvedIngredients:[approved('test_a'),approved('test_b')],rules:[rule]};
const run=(formulation=f,policy=p)=>evaluateSameBag({formulation,policy,now,clinicalClearance:true,clinicalChecks:{contraindicationsCleared:true,medicationsReviewed:true,labsReviewed:true,clinicianOrderVerified:true}});
test('legacy selection is nonauthorizing even with fabricated approved pair or single-base evidence',()=>{
 for(const administration of ['same_bag','y_site','sequential_only','same_bag_same_line']){
  const policy={status:'approved',formulationVersion:version,items:[{id:'test_a',type:'base'},{id:'test_b',type:'addon'}],rules:[{...rule,administration}]};
  for(const selected of [['test_a'],['test_a','test_b']])assert.equal(evaluateIvSelection({selected,policy,clinicalClearance:true,formulationVersion:version}).allowed,false);
 }
});
test('exact synthetic policy can pass preliminary review; conflicting or stale evidence cannot',()=>{
 assert.equal(run().status,'eligible_for_final_pharmacist_and_clinician_verification');
 for(const rules of [[],[{...rule,administration:'y_site'}],[{...rule,administration:'same_bag'}],[{...rule,administration:'sequential_only'}],[{...rule,expiresAt:now}],[rule,{...rule,status:'blocked'}]])assert.equal(run(f,{...p,rules}).allowed,false);
 assert.equal(run(f,{...p,approvedIngredients:[...p.approvedIngredients,{...p.approvedIngredients[0],status:'blocked'}]}).allowed,false);
});
test('separate push blocked even with contradictory synthetic approval',()=>{
 const id='glutathione_push';
 assert.equal(run({...f,ingredients:[ingredient(id)]},{...p,approvedIngredients:[approved(id)],rules:[]}).allowed,false);
 assert.equal(run({...f,ingredients:[{...ingredient('test_a'),sameBagAllowed:false}]},{...p,rules:[]}).allowed,false);
});
