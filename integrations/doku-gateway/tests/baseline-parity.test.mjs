import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateCheckout,CATALOG} from '../src/catalog.mjs';
import {emailHtml} from '../src/fulfillment.mjs';
import {createWorker} from '../src/index.mjs';
const recovered=readFileSync(new URL('../baseline/production.mjs',import.meta.url),'utf8');
const baseline=await import('data:text/javascript;base64,'+Buffer.from(recovered+'\nexport {validateCheckout,emailHtml};').toString('base64'));
const customer={name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'};
for(const id of Object.keys(CATALOG))test(`baseline parity: ${id}`,()=>{
 const input={idempotency_key:crypto.randomUUID(),items:[{id,quantity:1}],customer};
 assert.deepEqual(validateCheckout(input),baseline.validateCheckout(input));
});
for(const items of [[{id:'letter',quantity:2}],[{id:'letter_dfy',quantity:1},{id:'voices',quantity:1}],[{id:'unknown',quantity:1}],[]])test(`baseline validation parity: ${JSON.stringify(items)}`,()=>{
 const input={idempotency_key:crypto.randomUUID(),items,customer};let a,b;
 try{validateCheckout(input)}catch(e){a=e.message}try{baseline.validateCheckout(input)}catch(e){b=e.message}assert.equal(a,b);assert.ok(a);
});
for(const id of ['letter','letter_dfy','voices'])test(`baseline email parity: ${id}`,()=>{
 const data={name:'QA',invoice:'ORDER-LETTER-1234567890123ABC',amount:CATALOG[id].price,rows:[{product_id:id,studio_url:'https://letter.for-you-always.my.id/studio/qa'}],orderItems:[{id,name:CATALOG[id].name}],statusUrl:'https://example.invalid/status'};
 assert.equal(emailHtml(data),baseline.emailHtml(data));
});
test('baseline route parity',async()=>{
 for(const path of ['/api/health','/missing','/api/orders/invalid']){
  const env={DOKU_ENV:'production',STOREFRONT_ACCESS_TOKEN:'local-test-access-12345678901234567890'};
  const a=await createWorker().fetch(new Request('https://qa.invalid'+path),env,{});
  const b=await baseline.createWorker().fetch(new Request('https://qa.invalid'+path),env,{});
  assert.equal(a.status,b.status);assert.equal(await a.text(),await b.text());assert.deepEqual([...a.headers],[...b.headers]);
 }
});
