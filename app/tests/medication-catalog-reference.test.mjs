import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMedicationCode,resolveMedicationCode} from '../lib/medication-code.mjs';
const read=name=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
const catalog=read('anazao-product-catalog.json'),evidence=read('iv-evidence-review.json'),policy=read('iv-combination-policy.json');
const ref=catalog.office_use_reference,rows=ref.variants;
const product=id=>rows.filter(r=>r.product_id===id);
test('office-use reference retains distinct exact supplier presentations without accepting stock',()=>{
 assert.equal(ref.source.revision,'110126');
 assert.equal(ref.source.sha256,null);
 assert.equal(rows.length,21);
 assert.equal(new Set(rows.map(r=>r.reference_id)).size,rows.length);
 for(const r of rows){
  assert.ok(catalog.products.some(p=>p.id===r.product_id&&p.listing_sections.includes('503b')));
  assert.equal(r.source_id,ref.source.id);assert.equal(r.source_page,1);
  assert.ok(Number.isInteger(r.source_row)&&r.source_row>0);
  assert.ok(r.listed_strengths.every(x=>x.amount>0&&['mg/mL','mcg/mL'].includes(x.unit)));
  assert.ok(['sdv','mdv'].includes(r.container_type));
  assert.ok(Number.isSafeInteger(r.package_volume_ml)&&r.package_volume_ml>0);
  assert.equal(r.stock_enabled,false);assert.equal(r.clinical_use_enabled,false);
  for(const k of ['verified_supplier_sku','verified_gtin','verified_label','verified_storage','verified_expiry_bud_policy','verified_opened_discard_policy'])assert.equal(r[k],null);
  assert.equal(r.regulatory_review,'required');assert.equal(r.compatibility_review,'required');
 }
 assert.deepEqual(product('ascorbic_acid_pf').map(x=>x.package_volume_ml),[10,30]);
 assert.deepEqual(product('methylcobalamin').map(x=>x.listed_strengths[0].amount),[5000,10000]);
 assert.deepEqual(product('nad_pf').map(x=>[x.listed_strengths[0].amount,x.package_volume_ml,x.container_type]),[[125,4,'sdv']]);
 assert.deepEqual(product('nad_preserved').map(x=>[x.listed_strengths[0].amount,x.package_volume_ml,x.container_type]),[[100,10,'mdv']]);
 assert.ok(ref.excluded_legacy_products.some(r=>r.product_id==='l_carnitine'));
 assert.ok(ref.excluded_legacy_products.some(r=>r.product_id==='vitamin_d3_olive_oil'));
 assert.equal(ref.commercial_candidates.stock_enabled,false);
});
test('clinical restrictions and unknown evidence remain held',()=>{
 const [full]=product('plenishiv'),[re]=product('replenx');
 assert.equal(full.container_type,'sdv');assert.equal(re.container_type,'sdv');
 assert.deepEqual(full.listed_strengths.filter(x=>x.ingredient!=='cyanocobalamin'),re.listed_strengths);
 assert.equal(re.availability,'supplier_confirmation_required');
 assert.deepEqual(product('mic_b12')[0].listed_routes,['im']);
 assert.deepEqual(product('phosphatidylcholine')[0].listed_routes,['sq']);
 assert.equal(product('phosphatidylcholine')[0].formulary_status,'not_selected');
 assert.deepEqual(product('plaquex_compounded')[0].unquantified_ingredients,['sodium_deoxycholate']);
 assert.equal(policy.items.find(x=>x.id==='mini_myers').relativeDoseFraction,0.5);
 assert.equal(policy.items.find(x=>x.id==='full_myers').relativeDoseFraction,1);
 assert.equal(policy.items.find(x=>x.id==='mini_myers').supplierProductId,policy.items.find(x=>x.id==='full_myers').supplierProductId);
 assert.equal(policy.items.find(x=>x.id==='glutathione_push').sameBagAllowed,false);
 assert.equal(policy.status,'draft_no_combinations_approved');assert.deepEqual(policy.rules,[]);
 assert.deepEqual(policy.supplier_reference_review.approved_pairs,[]);assert.deepEqual(policy.supplier_reference_review.approved_formulations,[]);
 assert.deepEqual(evidence.auto_approved_pairs,[]);assert.deepEqual(evidence.supplier_catalog_review.auto_approved_pairs,[]);
 assert.equal(evidence.supplier_catalog_review.sdv_reuse_allowed,false);
 for(const item of evidence.supplier_catalog_review.review_candidates){assert.equal(item.status,'requires_review');assert.equal(item.public_activation,false);}
});
test('reference identifiers cannot act as verified scan mappings',()=>{
 assert.deepEqual(ref.verified_scan_mappings,[]);
 for(const r of rows)assert.deepEqual(resolveMedicationCode(parseMedicationCode(r.reference_id),ref.verified_scan_mappings),{status:'unresolved'});
 assert.deepEqual(resolveMedicationCode(parseMedicationCode('(01)00012345600012(17)271231(10)DEMO'),ref.verified_scan_mappings),{status:'unresolved'});
});
