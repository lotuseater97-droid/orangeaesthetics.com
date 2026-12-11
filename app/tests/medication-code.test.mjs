import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMedicationCode as parse,validGtin,resolveMedicationCode as resolve} from '../lib/medication-code.mjs';
const gtin='00012345600012', gs='\x1d';
test('reads exact GS1 product, lot, expiration and serial from bracketed label',()=>{
 assert.deepEqual(parse('(01)'+gtin+'(17)271231(10)LOT-1(21)SER-2'),{kind:'gs1',gtin,lot:'LOT-1',expiresOn:'2027-12-31',serial:'SER-2'});
});
test('reads FNC1-delimited native scan, preserving variable field boundaries',()=>{
 assert.deepEqual(parse(']d201'+gtin+'1727123110LOT-1'+gs+'21SER-2'),{kind:'gs1',gtin,lot:'LOT-1',expiresOn:'2027-12-31',serial:'SER-2'});
});
test('missing lot and dates remain null; no inferred metadata',()=>assert.deepEqual(parse('(01)'+gtin),{kind:'gs1',gtin,lot:null,expiresOn:null,serial:null}));
test('GTIN checksum and exact leading zeros',()=>{assert.equal(validGtin(gtin),true);assert.deepEqual(parse(gtin),{kind:'gtin',gtin});assert.equal(parse(gtin.slice(0,-1)+'9').kind,'invalid');assert.equal(parse('012345600012').gtin,gtin);});
test('invalid or duplicate GS1 fields fail closed',()=>{
 for(const value of ['(01)'+gtin+'(17)270230','(01)'+gtin+'(17)271200','(01)'+gtin+'(10)A(10)B','(01)'+gtin+'(99)ABC','(17)271231','(01)'+gtin+'(21)','(01)'+gtin+'(10)'+('a'.repeat(21)),']d201'+gtin+'10LOT'+gs])assert.equal(parse(value).kind,'invalid',value);
});
test('vial QR distinct from patient token; rejects URLs, markup and oversized codes',()=>{
 assert.deepEqual(parse('oam1_12345678-1234-4123-8123-123456789abc'),{kind:'clinic_vial',vialId:'12345678-1234-4123-8123-123456789abc'});
 for(const value of ['oa1_'+'A'.repeat(43),'oam1_bad','https://example.invalid/med','<script>','A'.repeat(257),'ABC\nDEF',null])assert.equal(parse(value).kind,'invalid');
});
test('unknown supplier code is only a reference; no automatic medication lookup',()=>{
 const p=parse('SUP-123');assert.deepEqual(p,{kind:'supplier_code',code:'SUP-123'});assert.deepEqual(resolve(p,[]),{status:'unresolved'});
 assert.deepEqual(resolve(p,[{supplierCode:'SUP-123',sku:'sku-a',verified:false}]),{status:'unresolved'});
 assert.deepEqual(resolve(p,[{supplierCode:'SUP-123',sku:'sku-a',verified:true}]),{status:'mapped_for_review',sku:'sku-a'});
 assert.deepEqual(resolve(p,[{supplierCode:'SUP-123',sku:'sku-a',verified:true},{supplierCode:'SUP-123',sku:'sku-b',verified:true}]),{status:'unresolved'});
});
test('GS1 lookup matches only exact validated GTIN',()=>{
 const p=parse('(01)'+gtin);assert.deepEqual(resolve(p,[{gtin,sku:'demo-vial',verified:true}]),{status:'mapped_for_review',sku:'demo-vial'});
 assert.deepEqual(resolve(p,[{gtin:'123',sku:'demo-vial',verified:true}]),{status:'unresolved'});
});
