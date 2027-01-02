export type InvitationFormAction={url:string|null};
export function readInvitationFormAction(fulfillment:unknown,status:unknown,sandbox=false):InvitationFormAction|null{
 if(status!=='paid'||!fulfillment||typeof fulfillment!=='object')return null;
 const value=fulfillment as Record<string,unknown>,rows=Array.isArray(value.items)?value.items:[value],row=rows.find((r):r is Record<string,unknown>=>!!r&&typeof r==='object'&&r.product_id==='invitation_dfy'&&r.customer_action_type==='form');if(!row)return null;
 if(row.status!=='ready'||typeof row.form_url!=='string'||row.form_url!==row.customer_action_url)return {url:null};
 try{const u=new URL(row.form_url),allowed=u.origin==='https://invitation.for-you-always.my.id'||sandbox&&['https://invitation-dfy-sandbox.aldoramadhan16.workers.dev','http://127.0.0.1:5584'].includes(u.origin);if(!allowed||u.username||u.password||u.search||!/^\/form\/idfy-[a-f0-9]{24}$/.test(u.pathname)||!/^#token=[A-Za-z0-9_-]{43}$/.test(u.hash))return {url:null};return {url:u.href};}catch{return {url:null};}
}
