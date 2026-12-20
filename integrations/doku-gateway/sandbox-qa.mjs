// Temporary remote QA entry. Never deploy this entry to a production Worker.
// All product generation and email delivery are fixtures. Only DOKU's sandbox API is reachable.
import {createWorker,applyPayment} from './sandbox-src/index.mjs';
import {runFulfillment} from './sandbox-src/fulfillment.mjs';
import {digest,equal} from './sandbox-src/doku.mjs';
async function handle(request,original,ctx){
  if(original.DOKU_ENV!=='sandbox')return Response.json({error:'Sandbox only'},{status:503});
  const env={...original,SANDBOX_EMAIL_ALLOWLIST:'qa-letter@example.invalid',LEGACY_GENERATOR_SECRET:'fixture-only'};
  env.LETTER_WORKER={async fetch(_url,init){
   const {id}=JSON.parse(init.body);
   await env.DB.prepare('INSERT INTO qa_generations(project_id,calls) VALUES (?,1) ON CONFLICT(project_id) DO UPDATE SET calls=calls+1').bind(id).run();
   return Response.json({projectId:id,url:`https://letter.for-you-always.my.id/studio/${id}#token=fixture-internal`});
  }};
  const transport=async(url,init)=>{
   const u=new URL(url);
   if(u.hostname==='api-sandbox.doku.com')return fetch(url,init);
   if(u.hostname==='api.resend.com'){
    const payload=JSON.parse(init.body),key=init.headers['Idempotency-Key'];
    await env.DB.prepare('INSERT INTO qa_emails(id,html,calls) VALUES (?,?,1) ON CONFLICT(id) DO UPDATE SET calls=calls+1').bind(key,payload.html).run();
    return Response.json({id:'fixture-email'});
   }
   throw Error('External request blocked in isolated QA');
  };
  const url=new URL(request.url);
  if(url.pathname.startsWith('/__qa/')){
   if(!equal(request.headers.get('Authorization'),`Bearer ${env.TEST_ACCESS_TOKEN}`))return Response.json({error:'Unauthorized'},{status:401});
   try{
    if(url.pathname==='/__qa/pay'&&request.method==='POST'){
     const input=await request.json();const row=await env.DB.prepare('SELECT * FROM sandbox_orders WHERE invoice=?').bind(input.invoice).first();
     if(!row)return Response.json({error:'Not found'},{status:404});
     const eventId='fixture:'+input.invoice;const payload={order:{invoice_number:input.invoice,amount:row.amount},transaction:{status:'SUCCESS'}};
     await applyPayment(env,input.invoice,payload,eventId,'qa_simulation',await digest(JSON.stringify(payload)));
     await runFulfillment(env,input.invoice,transport);
     return Response.json({simulated:true,invoice:input.invoice});
    }
    if(url.pathname==='/__qa/evidence'){
     const orders=await env.DB.prepare('SELECT invoice,amount,status,items_json FROM sandbox_orders ORDER BY created_at').all();
     const gifts=await env.DB.prepare('SELECT * FROM qa_generations').all();
     const emails=await env.DB.prepare('SELECT * FROM qa_emails').all();
     return Response.json({orders:orders.results,gifts:gifts.results,emails:emails.results});
    }
   }catch(e){return Response.json({error:String(e.message)},{status:400});}
   return Response.json({error:'Not found'},{status:404});
  }
  if(url.pathname==='/api/checkout'&&request.method==='POST'){
   const input=await request.clone().json();
   if(input.items?.length!==1||input.items[0]?.id!=='letter_dfy'||input.customer?.email!=='qa-letter@example.invalid')return Response.json({error:'Isolated QA accepts only the Letter test fixture'},{status:400});
  }
  return createWorker(transport).fetch(request,env,ctx);
}
export default {async fetch(request,env,ctx){
 const original=await handle(request,env,ctx);
 const response=new Response(original.body,original);
 response.headers.set('X-FYA-Isolated-QA','letter-delivery-v1');
 response.headers.set('Cache-Control','no-store');
 return response;
}};
