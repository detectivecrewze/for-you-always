import test from 'node:test';import assert from 'node:assert/strict';
import {createWorker} from '../src/index.mjs';
import {validateCheckout} from '../src/catalog.mjs';
import {deliveryFromItems} from '../src/letter-delivery.mjs';
import {setup,checkoutRequest,notification,customer} from './fixtures.mjs';
for(const mode of [null,'anonymous','courier'])test(`checkout/payment/fulfillment/email: ${mode||'no service'}`,async()=>{
 const f=setup(),worker=createWorker(f.fetchImpl);const amount=mode?45000:35000;
 const key=crypto.randomUUID();const created=await worker.fetch(checkoutRequest(mode,key),f.env,f.ctx);assert.equal(created.status,201);
 const order=await created.json();assert.equal(order.amount,amount);assert.equal(order.items.length,1);assert.equal(order.items[0].price,35000);assert.equal(order.delivery_service?.paid||false,false);
 assert.equal(f.calls.gift.length,0);assert.equal(f.calls.email.length,0);
 const receipt=f.calls.payment[0].order;assert.equal(receipt.amount,amount);assert.equal(receipt.line_items.reduce((s,x)=>s+x.price*x.quantity,0),amount);assert.equal(receipt.line_items.length,mode?2:1);
 const repeat=await worker.fetch(checkoutRequest(mode,key),f.env,f.ctx);assert.equal((await repeat.json()).invoice,order.invoice);assert.equal(f.calls.payment.length,1);
 const reqId=crypto.randomUUID();const paid=await worker.fetch(await notification(f.env,order.invoice,amount,{requestId:reqId}),f.env,f.ctx);assert.equal(paid.status,200);await f.flush();
 const duplicate=await worker.fetch(await notification(f.env,order.invoice,amount,{requestId:reqId}),f.env,f.ctx);assert.equal(duplicate.status,200);await f.flush();
 const read=await worker.fetch(new Request('https://qa-gateway.invalid/api/orders/'+order.invoice,{headers:{Authorization:'Bearer '+f.env.STOREFRONT_ACCESS_TOKEN}}),f.env,f.ctx);const status=await read.json();
 assert.equal(status.status,'paid');assert.equal(status.fulfillment.status,'ready');assert.equal(status.fulfillment.studio_url,null);assert.equal(status.email_delivery,'sent');assert.equal(f.calls.gift.length,1);assert.equal(f.calls.email.length,1);
 const projected=await f.env.DB.prepare('SELECT * FROM orders WHERE order_id = ?').bind(order.invoice).first();assert.equal(projected.status,'success');assert.equal(projected.shipping_details,null);assert.equal(projected.magic_link,'');assert.equal(projected.gross_amount,amount);
 const html=f.calls.email[0].html;assert.ok(!html.includes('internal-fixture-token'));assert.ok(!html.includes('https://letter.for-you-always.my.id/studio/'));
 if(mode){assert.equal(status.delivery_service.mode,mode);assert.equal(status.delivery_service.paid,true);assert.ok(html.includes('Rp10.000 sudah lunas'));assert.ok(html.includes(mode==='anonymous'?'Anonymous':'Perantara'));assert.ok(html.includes('refund biaya jasa'));}else{assert.equal(status.delivery_service,null);assert.ok(!html.includes('Rp10.000 sudah lunas'));}
});
test('changing service invalidates idempotency snapshot',async()=>{
 const f=setup(),worker=createWorker(f.fetchImpl),key=crypto.randomUUID();await worker.fetch(checkoutRequest('anonymous',key),f.env,f.ctx);
 assert.equal((await worker.fetch(checkoutRequest('courier',key),f.env,f.ctx)).status,409);
 assert.equal((await worker.fetch(checkoutRequest(null,key),f.env,f.ctx)).status,409);
 assert.equal((await worker.fetch(checkoutRequest('courier'),f.env,f.ctx)).status,201);
});
test('incorrect payment amount does not mark service paid',async()=>{
 const f=setup(),worker=createWorker(f.fetchImpl);const order=await (await worker.fetch(checkoutRequest('anonymous'),f.env,f.ctx)).json();
 assert.equal((await worker.fetch(await notification(f.env,order.invoice,35000),f.env,f.ctx)).status,400);await f.flush();assert.equal(f.calls.gift.length,0);assert.equal(f.calls.email.length,0);
 const row=await f.env.DB.prepare('SELECT status FROM doku_orders WHERE invoice = ?').bind(order.invoice).first();assert.equal(row.status,'pending');
});
for(const item of [{id:'letter',quantity:1,delivery_mode:'anonymous'},{id:'voices_dfy',quantity:1,delivery_mode:'courier'},{id:'letter_dfy',quantity:1,delivery_mode:'unknown'},{id:'letter_dfy',quantity:1,delivery_mode:['anonymous']},{id:'letter_dfy',quantity:1,delivery_mode:'anonymous',fee:1},{id:'letter_dfy',quantity:2,delivery_mode:'anonymous'}])test(`invalid service contract: ${JSON.stringify(item)}`,()=>{
 assert.throws(()=>validateCheckout({items:[item],idempotency_key:crypto.randomUUID(),customer}));
});
test('multiple DFY letters remain disallowed',()=>assert.throws(()=>validateCheckout({items:[{id:'letter_dfy',quantity:1},{id:'letter_dfy',quantity:1}],idempotency_key:crypto.randomUUID(),customer})));
test('old order amount alone never implies prepaid delivery',()=>{
 assert.equal(deliveryFromItems([{id:'letter_dfy',price:45000}],'paid'),null);
 assert.equal(deliveryFromItems([{id:'letter_dfy',delivery_service:{mode:['anonymous'],fee:10000}}],'paid'),null);
 assert.equal(deliveryFromItems([{id:'letter_dfy',delivery_service:{mode:'anonymous',fee:10000}}],'pending').paid,false);
});
