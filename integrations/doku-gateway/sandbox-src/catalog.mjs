import {validateCheckout as baseValidate, CATALOG, SELF_SERVICE, DONE_FOR_YOU_IDS} from '../src/catalog.mjs';
function validateCheckout(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return baseValidate(input);
 const {return_to_local,...rest}=input;
 if(return_to_local!==undefined&&return_to_local!==true)throw Error('Tujuan kembali tidak valid.');
 return {...baseValidate(rest),...(return_to_local?{returnToLocal:true}:{})};
}
export {validateCheckout,CATALOG,SELF_SERVICE,DONE_FOR_YOU_IDS};
