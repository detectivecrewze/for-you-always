import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {signature,digest} from '../src/doku.mjs';
export class LocalD1 {
 constructor(){this.sqlite=new DatabaseSync(':memory:');this.sqlite.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));}
 prepare(sql){const db=this.sqlite;return {sql,args:[],bind(...args){this.args=args;return this;},async first(){return db.prepare(sql).get(...this.args)||null;},async all(){return {results:db.prepare(sql).all(...this.args)};},async run(){const r=db.prepare(sql).run(...this.args);return {meta:{changes:Number(r.changes)}};}};}
 async batch(statements){this.sqlite.exec('BEGIN');try{const r=[];for(const s of statements)r.push(await s.run());this.sqlite.exec('COMMIT');return r;}catch(e){this.sqlite.exec('ROLLBACK');throw e;}}
}
export const customer={name:'QA Letter',email:'qa-letter@example.invalid',phone:'081234567890'};
export function setup(){
 const calls={payment:[],email:[],gift:[]};const DB=new LocalD1();
 const env={DB,DOKU_ENV:'production',DOKU_CLIENT_ID:'functional-test-client',DOKU_SECRET_KEY:'functional-test-key',STOREFRONT_ACCESS_TOKEN:'functional-test-access-12345678901234567890',RESEND_API_KEY:'no-real-email-key',PUBLIC_BASE_URL:'https://qa-gateway.invalid',STOREFRONT_ORIGIN:'https://qa-storefront.invalid',LEGACY_GENERATOR_SECRET:'fixture-only'};
 env.LETTER_WORKER={async fetch(_url,init){const p=JSON.parse(init.body);calls.gift.push(p);return Response.json({url:`https://letter.for-you-always.my.id/studio/${p.id}#token=internal-fixture-token`,projectId:p.id});}};
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);
  if(u.hostname==='api.doku.com'&&u.pathname==='/checkout/v1/payment'){const p=JSON.parse(init.body);calls.payment.push(p);return Response.json({response:{payment:{url:`https://checkout.doku.com/test/${p.order.invoice_number}`}}});}
  if(u.hostname==='api.resend.com'){calls.email.push(JSON.parse(init.body));return Response.json({id:'fixture-email-'+calls.email.length});}
  throw Error('Unexpected external request: '+u.hostname+u.pathname);
 };
 const pending=[];const ctx={waitUntil(p){pending.push(p);}};
 return {env,calls,fetchImpl,ctx,async flush(){await Promise.all(pending.splice(0));}};
}
export function checkoutRequest(mode,key=crypto.randomUUID()){
 return new Request('https://qa-gateway.invalid/api/checkout',{method:'POST',headers:{Authorization:'Bearer functional-test-access-12345678901234567890','Content-Type':'application/json'},body:JSON.stringify({idempotency_key:key,items:[{id:'letter_dfy',quantity:1,...(mode?{delivery_mode:mode}:{})}],customer})});
}
export async function notification(env,invoice,amount,{status='SUCCESS',requestId=crypto.randomUUID()}={}){
 const raw=JSON.stringify({order:{invoice_number:invoice,amount},transaction:{status}});const requestTimestamp=new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
 return new Request('https://qa-gateway.invalid/api/doku/notifications',{method:'POST',headers:{'Client-Id':env.DOKU_CLIENT_ID,'Request-Id':requestId,'Request-Timestamp':requestTimestamp,Signature:await signature(env.DOKU_SECRET_KEY,{clientId:env.DOKU_CLIENT_ID,requestId,requestTimestamp,target:'/api/doku/notifications',bodyDigest:await digest(raw)})},body:raw});
}
