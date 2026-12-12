import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {issueOpaqueToken} from '../lib/qr-token.mjs';
import {encodeCheckinQr,encodeMedicationVialQr} from '../lib/local-checkin-qr.mjs';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url),decode=require('jsqr');
function pixels(matrix,scale=6){
 const size=(matrix.length+8)*scale,rgba=new Uint8ClampedArray(size*size*4).fill(255);
 for(let y=0;y<matrix.length;y++)for(let x=0;x<matrix.length;x++)if(matrix[y][x]==='1')for(let v=0;v<scale;v++)for(let u=0;u<scale;u++){
  const at=(((y+4)*scale+v)*size+(x+4)*scale+u)*4;rgba[at]=rgba[at+1]=rgba[at+2]=0;
 }
 return {rgba,size};
}
test('pinned independent QR decoder roundtrips opaque credentials, not identity or URL',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
 assert.equal(manifest.dependencies['qrcode-generator'],'2.0.4');assert.equal(manifest.dependencies.jsqr,'1.4.0');
 for(let i=0;i<16;i++){
  const token=issueOpaqueToken(),matrix=encodeCheckinQr(token);
  assert.equal(matrix.length,33);assert.ok(matrix.every(r=>/^[01]{33}$/.test(r)));
  const {rgba,size}=pixels(matrix);const result=decode(rgba,size,size,{inversionAttempts:'dontInvert'});
  assert.ok(result,'Generated QR could not be decoded');assert.ok(result.data===token,'QR does not match credential');
 }
 for(const bad of ['https://example.invalid','demo-account','oa1_'+('A'.repeat(42)),null])assert.throws(()=>encodeCheckinQr(bad),/Invalid check-in credential/);
});

test('individual medication vial labels roundtrip only retained-style opaque vial identities and never check-in credentials',()=>{
 const ids=Array.from({length:16},()=> 'oam1_'+randomUUID()),matrices=ids.map(encodeMedicationVialQr);
 assert.equal(new Set(matrices.map(m=>m.join(''))).size,ids.length);
 for(const [i,matrix] of matrices.entries()){assert.deepEqual(encodeMedicationVialQr(ids[i]),matrix);assert.equal(matrix.length,33);assert.ok(matrix.every(r=>/^[01]{33}$/.test(r)));const {rgba,size}=pixels(matrix);assert.equal(decode(rgba,size,size,{inversionAttempts:'dontInvert'})?.data,ids[i]);assert.throws(()=>encodeCheckinQr(ids[i]),/Invalid check-in credential/);}
 for(const bad of [issueOpaqueToken(),'https://example.invalid','fixture-medication','oam1_invalid','oam1_'+randomUUID().toUpperCase(),null])assert.throws(()=>encodeMedicationVialQr(bad),/Invalid medication vial identity/);
});
