import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../../worker.mjs';
test('fictional previews blocked before public asset lookup',async()=>{
 let hits=0;const env={ASSETS:{fetch:async()=>{hits++;return new Response('asset');}}};
 for(const base of ['member-preview','staff-preview','owner-preview'])for(const path of ['/'+base,'/'+base+'/', '/'+base+'.html','/'+base.toUpperCase()+'.HTML','/%'+base.charCodeAt(0).toString(16)+base.slice(1)+'.html','/'+base+'%2ehtml','/'+base+'%252ehtml'])for(const method of ['GET','HEAD'])assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com'+path,{method}),env)).status,404,path);
 assert.equal(hits,0);
 for(const path of ['/index.html','/memberships.html','/shop.html','/site-search.js'])assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com'+path),env)).status,200);
 assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com/provider.html'),env)).status,308);
 const exclusions=readFileSync(new URL('../../.assetsignore',import.meta.url),'utf8').split(/\r?\n/);
 for(const base of ['member','staff','owner'])assert.ok(exclusions.includes('/'+base+'-preview.html'));
});
