import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {setup,notification} from './fixtures.mjs';import{createWorker as production}from'../src/index.mjs';import{createWorker as sandbox}from'../sandbox-src/index.mjs';
import{pathToFileURL}from'node:url';import{resolve}from'node:path';
const productRoot=process.env.CONFESSION_PRODUCT_REPO;
const productUrl=productRoot?pathToFileURL(resolve(productRoot)+'/'):null;
const worker=productUrl?(await import(new URL('worker/index.js',productUrl))).default:null;
const environment=productUrl?(await import(new URL('worker/form-fixture.mjs',productUrl))).environment:null;
const integration={skip:!productRoot};
import{validateConfessionUrl,formAction}from'../src/confession-form.mjs';
for(const sb of [false,true])test((sb?'sandbox':'production-source local')+' paid Confession DFY gets one form, no internal Studio in customer/email',integration,async()=>{
 const t=setup(),table=sb?'sandbox':'doku';t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-doku.sql',import.meta.url),'utf8'));
 if(sb){const schema=readFileSync(new URL('../schema.sql',import.meta.url),'utf8').split('CREATE TABLE inventory')[0].replaceAll('doku_','sandbox_');t.env.DB.sqlite.exec(schema);t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-sandbox.sql',import.meta.url),'utf8'));}
 Object.assign(t.env,{DOKU_ENV:sb?'sandbox':'production',TEST_ACCESS_TOKEN:'local-functional-test-access-12345678901234567890',SANDBOX_EMAIL_ALLOWLIST:'qa-letter@example.invalid',CONFESSION_FORM_ENABLED:'true',CRUSH_NOTE_INGEST_SECRET:'local-ingest-only'});
 const product=environment();product.PUBLIC_APP_URL='https://would.for-you-always.my.id';product.MEDIA_PUBLIC_ORIGIN=product.PUBLIC_APP_URL;let calls=0,fail=false;
 t.env.CRUSH_NOTE_WORKER={async fetch(url,init){calls++;if(fail)return Response.json({error:'Synthetic failure'},{status:503});return worker.fetch(new Request('http://127.0.0.1:5297'+new URL(url).pathname,init),product);}};
 const fetchImpl=async(url,init)=>{if(new URL(url).hostname==='api-sandbox.doku.com'){t.calls.payment.push(JSON.parse(init.body));return Response.json({response:{payment:{url:'https://sandbox.doku.com/local-fixture'}}});}return t.fetchImpl(url,init);};
 const app=(sb?sandbox:production)(fetchImpl),token=sb?t.env.TEST_ACCESS_TOKEN:t.env.STOREFRONT_ACCESS_TOKEN;
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const checkout=()=>new Request('https://qa-gateway.invalid/api/checkout',{method:'POST',headers,body:JSON.stringify({idempotency_key:key,items:[{id:'confession-page_dfy',quantity:1}],customer:{name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'}})}),key=crypto.randomUUID();
 let r=await app.fetch(checkout(),t.env,t.ctx);assert.equal(r.status,201);const pending=await r.json();assert.equal(pending.amount,35000);assert.equal(calls,0);assert.equal(JSON.stringify(pending).includes('#token='),false);
 assert.equal((await app.fetch(checkout(),t.env,t.ctx)).status,200);assert.equal(t.calls.payment.length,1);
 const callback=await notification(t.env,pending.invoice,35000);r=await app.fetch(callback.clone(),t.env,t.ctx);assert.equal(r.status,200);await t.flush();
 const view=await(await app.fetch(new Request('https://qa-gateway.invalid/api/orders/'+pending.invoice,{headers}),t.env,t.ctx)).json();assert.equal(view.fulfillment.customer_action_type,'form');assert.ok(view.fulfillment.form_url.includes('/form/crush-note-'));assert.equal(view.fulfillment.studio_url,null);assert.equal(view.fulfillment.gift_url,null);
 const row=t.env.DB.sqlite.prepare('SELECT * FROM '+table+'_fulfillment_items WHERE invoice=?').get(pending.invoice);assert.equal(row.customer_action_url,row.form_url);assert.ok(row.studio_url.includes('/studio/'));assert.equal(JSON.stringify(view).includes(row.studio_url),false);assert.equal(t.calls.email.length,1);assert.match(t.calls.email[0].html,/Isi form Confession/);assert.equal(t.calls.email[0].html.includes(row.studio_url),false);assert.match(t.calls.email[0].html,/bahan lengkap/);
 await app.fetch(callback,t.env,t.ctx);await t.flush();assert.equal(t.calls.email.length,1);assert.equal(product.writes.filter(k=>k.startsWith('form-access:')).length,1);
 assert.equal((await app.fetch(new Request('https://qa-gateway.invalid/api/checkout',{method:'POST',headers,body:JSON.stringify({idempotency_key:crypto.randomUUID(),items:[{id:'confession-page_dfy',quantity:1,price:1}],customer:{name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'}})}),t.env,t.ctx)).status,400);
});
test('customer form action needs ready typed form row; old DFY and internal URLs stay unavailable',()=>{
 const row={product_id:'confession-page_dfy',status:'ready',customer_action_type:'form',form_url:'https://would.for-you-always.my.id/form/crush-note-'+('a'.repeat(24))+'#token='+('b'.repeat(64))};row.customer_action_url=row.form_url;assert.ok(formAction(row));assert.equal(formAction({...row,status:'needs_review'}),null);assert.equal(formAction({...row,product_id:'letter_dfy'}),null);assert.equal(formAction({...row,customer_action_type:null}),null);assert.equal(formAction({...row,form_url:'https://evil.invalid/form/a'}),null);
 assert.throws(()=>validateConfessionUrl('http://127.0.0.1:5296/form/a',{DOKU_ENV:'production',CONFESSION_FORM_ALLOW_LOCAL:'true'},{form:true}));
});
test('paid form generator failure recovers without a second payment, project or email',integration,async()=>{
 const t=setup();t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-doku.sql',import.meta.url),'utf8'));
 const invoice='FYADK'+('C'.repeat(24)),time=Math.floor(Date.now()/1000),customer={name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'};
 t.env.DB.sqlite.prepare('INSERT INTO doku_orders(invoice,idempotency_key,fingerprint,request_id,request_body,amount,items_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,\'paid\',?,?)').run(invoice,crypto.randomUUID(),'local-fixture',crypto.randomUUID(),JSON.stringify({customer}),35000,JSON.stringify([{id:'confession-page_dfy',quantity:1,intake_mode:'form_v1'}]),time,time);
 // Turning off new checkouts must not remove a form already promised by the paid snapshot.
 Object.assign(t.env,{CONFESSION_FORM_ENABLED:'false',CRUSH_NOTE_INGEST_SECRET:'local-ingest-only'});
 const product=environment();product.PUBLIC_APP_URL='https://would.for-you-always.my.id';let fail=true;
 t.env.CRUSH_NOTE_WORKER={async fetch(url,init){if(fail)return Response.json({error:'Synthetic generator failure'},{status:503});return worker.fetch(new Request('http://127.0.0.1:5297'+new URL(url).pathname,init),product);}};
 const app=production(t.fetchImpl),request=()=>new Request('https://qa-gateway.invalid/api/orders/'+invoice+'/fulfill',{method:'POST',headers:{authorization:'Bearer '+t.env.STOREFRONT_ACCESS_TOKEN}});
 let r=await(await app.fetch(request(),t.env,t.ctx)).json();assert.equal(r.status,'paid');assert.equal(r.fulfillment.status,'needs_review');assert.equal(r.fulfillment.customer_action_type,'form');assert.equal(r.fulfillment.customer_action_url,null);assert.equal(t.calls.email.length,0);assert.equal(t.calls.payment.length,0);
 fail=false;t.env.DB.sqlite.prepare('UPDATE doku_fulfillment_items SET updated_at=0 WHERE invoice=?').run(invoice);
 r=await(await app.fetch(request(),t.env,t.ctx)).json();assert.equal(r.fulfillment.status,'ready');assert.ok(r.fulfillment.form_url);assert.equal(r.fulfillment.studio_url,null);assert.equal(t.calls.email.length,1);
 await app.fetch(request(),t.env,t.ctx);assert.equal(t.calls.email.length,1);assert.equal(product.writes.filter(k=>k.startsWith('project-draft:')).length,1);assert.equal(product.writes.filter(k=>k.startsWith('form-access:')).length,1);
});
test('old paid Confession DFY snapshot keeps WhatsApp and legacy ingestion after flag activation',async()=>{
 const t=setup(),invoice='FYADK'+('D'.repeat(24)),time=Math.floor(Date.now()/1000),customer={name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'};
 t.env.DB.sqlite.prepare('INSERT INTO doku_orders(invoice,idempotency_key,fingerprint,request_id,request_body,amount,items_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,\'paid\',?,?)').run(invoice,crypto.randomUUID(),'local-fixture',crypto.randomUUID(),JSON.stringify({customer}),35000,JSON.stringify([{id:'confession-page_dfy',quantity:1}]),time,time);
 Object.assign(t.env,{CONFESSION_FORM_ENABLED:'true',CRUSH_NOTE_INGEST_SECRET:'local-ingest-only'});let payload;
 t.env.CRUSH_NOTE_WORKER={async fetch(url,init){payload=JSON.parse(init.body);return Response.json({projectId:'crush-note-'+('e'.repeat(24)),studioUrl:'https://would.for-you-always.my.id/studio/?project=crush-note-'+('e'.repeat(24))+'&token=legacy-only'});}};
 const app=production(t.fetchImpl),r=await(await app.fetch(new Request('https://qa-gateway.invalid/api/orders/'+invoice+'/fulfill',{method:'POST',headers:{authorization:'Bearer '+t.env.STOREFRONT_ACCESS_TOKEN}}),t.env,t.ctx)).json();assert.equal(r.fulfillment.customer_action_type,undefined);assert.equal(r.fulfillment.studio_url,null);assert.equal(payload.fulfillmentMode,undefined);assert.match(t.calls.email[0].html,/Kirim bahan via WhatsApp/);assert.equal(t.calls.email[0].html.includes('Isi form Confession'),false);
});
test('email failure retries the same form and idempotency key without regenerating a project',integration,async()=>{
 const t=setup();t.env.DB.sqlite.exec(readFileSync(new URL('../migrations/001-confession-form-doku.sql',import.meta.url),'utf8'));const invoice='FYADK'+('F'.repeat(24)),time=Math.floor(Date.now()/1000),customer={name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'};
 t.env.DB.sqlite.prepare('INSERT INTO doku_orders(invoice,idempotency_key,fingerprint,request_id,request_body,amount,items_json,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,\'paid\',?,?)').run(invoice,crypto.randomUUID(),'local-fixture',crypto.randomUUID(),JSON.stringify({customer}),35000,JSON.stringify([{id:'confession-page_dfy',quantity:1,intake_mode:'form_v1'}]),time,time);
 Object.assign(t.env,{CRUSH_NOTE_INGEST_SECRET:'local-ingest-only'});const product=environment();product.PUBLIC_APP_URL='https://would.for-you-always.my.id';let generatorCalls=0,emailFail=true;const emailKeys=[];
 t.env.CRUSH_NOTE_WORKER={async fetch(url,init){generatorCalls++;return worker.fetch(new Request('http://127.0.0.1:5297'+new URL(url).pathname,init),product);}};
 const app=production(async(url,init)=>{if(new URL(url).hostname==='api.resend.com'){emailKeys.push(init.headers['Idempotency-Key']);if(emailFail)return Response.json({error:'Synthetic email failure'},{status:503});}return t.fetchImpl(url,init);}),request=()=>new Request('https://qa-gateway.invalid/api/orders/'+invoice+'/fulfill',{method:'POST',headers:{authorization:'Bearer '+t.env.STOREFRONT_ACCESS_TOKEN}});
 const first=await(await app.fetch(request(),t.env,t.ctx)).json();assert.equal(first.fulfillment.status,'ready');assert.equal(first.email_delivery,'failed');assert.ok(first.fulfillment.form_url);assert.equal(generatorCalls,1);
 emailFail=false;const second=await(await app.fetch(request(),t.env,t.ctx)).json();assert.equal(second.email_delivery,'sent');assert.equal(second.fulfillment.form_url,first.fulfillment.form_url);assert.equal(generatorCalls,1);assert.equal(emailKeys[0],emailKeys[1]);assert.equal(t.calls.email.length,1);
});
