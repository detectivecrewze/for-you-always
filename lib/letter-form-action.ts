export type LetterFormAction={url:string|null};
export function readLetterFormAction(fulfillment:unknown,paymentStatus:unknown):LetterFormAction|null{
 if(paymentStatus!=="paid"||!fulfillment||typeof fulfillment!=="object")return null;const input=fulfillment as Record<string,unknown>,rows=Array.isArray(input.items)?input.items:[input],row=rows.find((x):x is Record<string,unknown>=>!!x&&typeof x==="object"&&x.product_id==="letter_dfy"&&x.customer_action_type==="form");if(!row)return null;
 if(row.status!=="ready"||typeof row.form_url!=="string"||row.form_url!==row.customer_action_url)return {url:null};try{const u=new URL(row.form_url);if(u.protocol!=="https:"||u.hostname!=="letter.for-you-always.my.id"||u.port||u.username||u.password||u.search||!/^\/form\/ldfy-[a-f0-9]{24}$/.test(u.pathname)||!/^#token=[A-Za-z0-9_-]{43}$/.test(u.hash))return {url:null};return {url:u.href};}catch{return {url:null};}
}
