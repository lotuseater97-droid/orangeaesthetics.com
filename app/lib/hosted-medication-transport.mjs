// Synthetic-only protected medication transport. Existing canonical services own authorization,
// retained revisions, concurrency, validation, inventory movements and clinical default-off safeguards.
import {createHostedMedicationCatalog} from './hosted-medication-catalog.mjs';
import {createHostedMedicationReceiving} from './hosted-medication-receiving.mjs';
import {createHostedMedicationLifecycle} from './hosted-medication-lifecycle.mjs';
import {createHostedMedicationLotRecall} from './hosted-medication-lot-recall.mjs';
import {createHostedMedicationCorrection} from './hosted-medication-correction.mjs';
import {createHostedMedicationPhysicalCount} from './hosted-medication-physical-count.mjs';
import {createHostedMedicationValuation} from './hosted-medication-valuation.mjs';
import {createHostedMedicationSupplierMatch} from './hosted-medication-supplier-match.mjs';
import {createHostedMedicationInventoryOverview} from './hosted-medication-inventory-overview.mjs';
import {parseMedicationCode} from './medication-code.mjs';
import {BusinessError} from './business-api.mjs';
export const medicationRoutes=Object.freeze({
 '/api/staff/medications/catalog':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"catalogList","direct":true}),
 '/api/staff/medications/catalog/change':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"catalogChange","direct":true,"fields":["item_id","request_id","expected_revision","action","evidence","reviewed"]}),
 '/api/staff/medications/catalog/history':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"catalogHistory","direct":true,"query":["item_id"]}),
 '/api/staff/medications/identify':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"identify","direct":true,"fields":["code"]}),
 '/api/staff/medications/receive':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"receive","direct":true,"fields":["item_id","request_id","catalog_revision","receipt_ref","lot","expires_on","bud_at","storage_ref","serials","total_cost_cents","expense_id","reviewed"]}),
 '/api/staff/medications/container':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"container","direct":true,"fields":["qr"]}),
 '/api/staff/medications/container/change':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"containerChange","direct":true,"fields":["qr","request_id","expected_revision","action","quantity_units","unit","discard_at","policy_ref","session_ref","reason_ref","reviewed"]}),
 '/api/staff/medications/container/history':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"containerHistory","direct":true,"fields":["qr"]}),
 '/api/staff/medications/recalls':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"recalls","direct":true,"query":["after"],"optionalQuery":true}),
 '/api/staff/medications/recalls/record':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"recallRecord","direct":true,"fields":["item_id","request_id","catalog_revision","lot","source_ref","reviewed"]}),
 '/api/staff/medications/recalls/affected':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"recallAffected","direct":true,"fields":["recall_id","after"]}),
 '/api/staff/medications/correction':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"correction","direct":true,"fields":["qr","correction_id","request_id","target_revision","expected_container_revision","action","corrected_used","corrected_wasted","unit","reason_ref","reviewed"]}),
 '/api/staff/medications/correction/history':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"correctionHistory","direct":true,"fields":["qr"]}),
 '/api/staff/medications/physical-count':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"physicalCount","direct":true,"fields":["qr","count_id","request_id","expected_container_revision","action","observed_remaining","unit","source_ref","reviewed"]}),
 '/api/staff/medications/physical-count/history':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"physicalHistory","direct":true,"fields":["qr"]}),
 '/api/staff/medications/valuation':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"valuation","direct":true,"query":["item_id"]}),
 '/api/staff/medications/directory':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"directory","direct":true,"fields":["kind","after","search"]}),
 '/api/staff/medications/supplier/coverage':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"supplierCoverage","direct":true}),
 '/api/staff/medications/supplier/change':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"supplierChange","direct":true,"fields":["expense_id","request_id","expected_revision","action","receipt_ids","reason_ref","reviewed"]}),
 '/api/staff/medications/supplier/history':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"supplierHistory","direct":true,"query":["expense_id"]}),
 '/api/staff/medications/overview':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"overview","direct":true}),
 '/api/staff/medications/threshold/change':Object.freeze({"method":"POST","kind":"staff","medication":true,"action":"thresholdChange","direct":true,"fields":["item_id","request_id","expected_revision","action","old_threshold","new_threshold","reason_ref","reviewed"]}),
 '/api/staff/medications/threshold/history':Object.freeze({"method":"GET","kind":"staff","medication":true,"action":"thresholdHistory","direct":true,"query":["item_id"]}),
});
const brand=new WeakMap();
export const isHostedMedicationTransport=(service,org)=>!!service&&brand.get(service)===org;
export function createHostedMedicationTransport({db,organizationId,now=Date.now,allowSyntheticMedicationTransport=false}={}){
 if(allowSyntheticMedicationTransport!==true)throw TypeError('Explicit disposable medication transport required');
 const config={db,organizationId,now};
 const catalog=createHostedMedicationCatalog({...config,allowSyntheticMedicationCatalog:true});
 const receiving=createHostedMedicationReceiving({...config,allowSyntheticMedicationReceiving:true});
 const lifecycle=createHostedMedicationLifecycle({...config,allowSyntheticMedicationLifecycle:true});
 const recall=createHostedMedicationLotRecall({...config,allowSyntheticMedicationLotRecall:true});
 const correction=createHostedMedicationCorrection({...config,allowSyntheticMedicationCorrection:true});
 const physical=createHostedMedicationPhysicalCount({...config,allowSyntheticMedicationPhysicalCount:true});
 const valuation=createHostedMedicationValuation({...config,allowSyntheticMedicationValuation:true});
 const supplier=createHostedMedicationSupplierMatch({...config,allowSyntheticMedicationSupplierMatch:true});
 const inventory=createHostedMedicationInventoryOverview({...config,allowSyntheticMedicationInventoryOverview:true});
 const code=value=>{if(typeof value!=='string'||!value.length||value.length>256)throw new BusinessError('VALIDATION','Bounded medication code required');return value;};
 const actions=Object.freeze({
  catalogList:actor=>catalog.list(actor),catalogChange:(actor,p)=>catalog.change(actor,p),catalogHistory:(actor,p)=>catalog.history(actor,p.item_id),
  identify:(actor,p)=>{const raw=code(p.code);return parseMedicationCode(raw).kind==='clinic_vial'?receiving.lookupContainer(actor,raw):catalog.lookup(actor,raw);},
  receive:(actor,p)=>receiving.receive(actor,p),container:(actor,p)=>receiving.lookupContainer(actor,code(p.qr)),
  containerChange:(actor,p)=>lifecycle.change(actor,p),containerHistory:(actor,p)=>lifecycle.history(actor,code(p.qr)),
  recalls:(actor,p)=>recall.list(actor,p?.after??null),recallRecord:(actor,p)=>recall.record(actor,p),recallAffected:(actor,p)=>recall.affected(actor,p.recall_id,p.after),
  correction:(actor,p)=>correction.change(actor,p),correctionHistory:(actor,p)=>correction.history(actor,code(p.qr)),
  physicalCount:(actor,p)=>physical.change(actor,p),physicalHistory:(actor,p)=>physical.history(actor,code(p.qr)),
  valuation:(actor,p)=>valuation.read(actor,p.item_id),supplierCoverage:actor=>supplier.coverage(actor),directory:(actor,p)=>supplier.directory(actor,p),supplierChange:(actor,p)=>supplier.change(actor,p),supplierHistory:(actor,p)=>supplier.history(actor,p.expense_id),
  overview:actor=>inventory.read(actor),thresholdChange:(actor,p)=>inventory.changeThreshold(actor,p),thresholdHistory:(actor,p)=>inventory.thresholdHistory(actor,p.item_id)
 });
 const result=Object.freeze({actions,inventory});brand.set(result,organizationId);return result;
}
