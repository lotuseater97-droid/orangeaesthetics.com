// Internal disposable-only test fixture; not a clinic policy or treatment authorization.
import {evaluateSameBag} from './same-bag-engine.mjs';
// Invented single-base fixture used only to exercise the policy engine, never exported or persisted as clinic policy.
const version='synthetic_single_basic_v1';
// Abstract test placeholders, not drug data or clinical instructions.
const formulation=Object.freeze({id:'fixture_only',version,diluentId:'fixture_carrier',finalVolumeMl:1,infusionMinutes:1,holdMinutes:1,ingredients:[{ingredientId:'fixture_component',sourceSku:'fixture_source',dose:1,unit:'fixture_unit',concentration:1,concentrationUnit:'fixture_concentration'}]});
const policy=Object.freeze({status:'approved',administration:'same_bag_same_line',formulationVersion:version,approvedDiluents:['fixture_carrier'],maxFinalVolumeMl:1,maxInfusionMinutes:1,maxHoldMinutes:1,approvedIngredients:[{ingredientId:'fixture_component',sourceSku:'fixture_source',unit:'fixture_unit',concentrationUnit:'fixture_concentration',status:'approved',maxDose:1,minConcentration:1,maxConcentration:1,maxTotalDose:1,sourceReference:'synthetic_test_only',reviewedBy:'synthetic_test_only',effectiveDate:'2000-01-01T00:00:00.000Z',expiresAt:'2100-01-01T00:00:00.000Z'}],rules:[]});

export const syntheticSingleBasePolicyVersion=version;
export function evaluateSyntheticSingleBase({clinicalClearance=false,clinicalChecks={},now}={}){
 return evaluateSameBag({formulation,policy,clinicalClearance,clinicalChecks,now});
}
