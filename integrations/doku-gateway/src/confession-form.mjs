export function validateConfessionUrl(value,env,{form=false}={}){
 if(typeof value!=='string')throw Error('Akses Confession belum siap');const u=new URL(value);
 const local=env.DOKU_ENV==='sandbox'&&env.CONFESSION_FORM_ALLOW_LOCAL==='true'&&u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname);
 if(!local&&(u.protocol!=='https:'||u.hostname!=='would.for-you-always.my.id'||(u.port&&u.port!=='443')))throw Error('Alamat Confession tidak diizinkan');
 if(u.username||u.password)throw Error('Alamat Confession tidak valid');
 if(form&&(!/^\/form\/crush-note-[a-f0-9]{24}$/.test(u.pathname)||u.search||!/^#token=[a-f0-9]{64}$/.test(u.hash)))throw Error('Akses form Confession tidak lengkap');
 if(!form&&(u.pathname!=='/studio/'||!/^crush-note-[a-f0-9]{24}$/.test(u.searchParams.get('project')||'')||!u.searchParams.get('token')))throw Error('Akses Studio Confession tidak lengkap');
 return u.href;
}
export function confessionResult(data,env){
 const formUrl=validateConfessionUrl(data.formUrl,env,{form:true}),studioUrl=validateConfessionUrl(data.internalStudioUrl,env);
 const projectId=data.projectId;if(!/^crush-note-[a-f0-9]{24}$/.test(projectId||'')||new URL(formUrl).pathname!=='/form/'+projectId||new URL(studioUrl).searchParams.get('project')!==projectId||data.customerActionType!=='form'||data.customerActionUrl!==formUrl)throw Error('Kontrak akses Confession tidak cocok');
 return{projectId,studioUrl,giftUrl:null,formUrl,customerActionType:'form',customerActionUrl:formUrl,fulfillmentMode:'done_for_you'};
}
export function formAction(row){
 if(row.product_id!=='confession-page_dfy'||row.status!=='ready'||row.customer_action_type!=='form'||!row.form_url||row.customer_action_url!==row.form_url)return null;
 // Stored links were checked at ingestion; restrict their role again before customer output.
 try{const u=new URL(row.form_url);if(!/^\/form\/crush-note-[a-f0-9]{24}$/.test(u.pathname)||!/^#token=[a-f0-9]{64}$/.test(u.hash))return null;if(u.protocol!=='https:'&&!(['127.0.0.1','localhost'].includes(u.hostname)&&u.protocol==='http:'))return null;if(u.protocol==='https:'&&u.hostname!=='would.for-you-always.my.id')return null;return{customer_action_type:'form',customer_action_url:u.href,form_url:u.href};}catch{return null;}
}
