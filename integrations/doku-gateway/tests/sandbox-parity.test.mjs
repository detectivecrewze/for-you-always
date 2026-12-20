import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {validateCheckout,CATALOG} from '../sandbox-src/catalog.mjs';
const source=readFileSync(new URL('../baseline/sandbox.mjs',import.meta.url),'utf8');
const baseline=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {validateCheckout};').toString('base64'));
const customer={name:'QA',email:'qa@example.invalid',phone:'081234567890'};
for(const id of Object.keys(CATALOG))test('sandbox catalog parity: '+id,()=>{
 for(const back of [false,true]){
  const input={idempotency_key:crypto.randomUUID(),items:[{id,quantity:1}],customer,...(back?{return_to_local:true}:{})};
  assert.deepEqual(validateCheckout(input),baseline.validateCheckout(input));
 }
});
for(const mode of ['anonymous','courier'])test('sandbox same service contract: '+mode,()=>{
 const input={idempotency_key:crypto.randomUUID(),items:[{id:'letter_dfy',quantity:1,delivery_mode:mode}],customer,return_to_local:true};const value=validateCheckout(input);assert.equal(value.amount,45000);assert.equal(value.items.length,1);assert.deepEqual(value.items[0].delivery_service,{mode,fee:10000});assert.equal(value.returnToLocal,true);
});
