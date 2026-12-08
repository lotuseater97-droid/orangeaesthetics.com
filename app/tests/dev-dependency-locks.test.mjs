import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
test('development manifests match npm lockfiles with pinned integrity',()=>{
 for(const relative of ['','server/']){
  const manifest=JSON.parse(readFileSync(new URL(relative+'package.json',root),'utf8'));
  const raw=readFileSync(new URL(relative+'package-lock.json',root));
  const lock=JSON.parse(raw);
  assert.equal(lock.lockfileVersion,3);
  assert.equal(lock.packages[''].name,manifest.name);
  assert.deepEqual(lock.packages[''].dependencies??{},manifest.dependencies??{});
  assert.deepEqual(lock.packages[''].devDependencies??{},manifest.devDependencies??{});
  for(const [path,p] of Object.entries(lock.packages)){
   if(!path)continue;
   assert.ok(p.version,path);
   assert.ok(p.resolved?.startsWith('https://registry.npmjs.org/'),path);
   assert.match(p.integrity??'',/^sha512-[A-Za-z0-9+/=]+$|^sha1-[A-Za-z0-9+/=]+$/,path);
  }
  console.log('OA lock SHA256 '+(relative||'app/')+' '+createHash('sha256').update(raw).digest('hex'));
 }
 const manifest=JSON.parse(readFileSync(new URL('package.json',root),'utf8'));
 assert.match(manifest.devDependencies.playwright,/^\d+\.\d+\.\d+$/);
 const lock=JSON.parse(readFileSync(new URL('package-lock.json',root),'utf8'));
 assert.equal(lock.packages['node_modules/playwright'].version,manifest.devDependencies.playwright);
});
