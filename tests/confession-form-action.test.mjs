import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import ts from'typescript';
const source=readFileSync(new URL('../lib/confession-form-action.ts',import.meta.url),'utf8');const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const {readConfessionFormAction:read}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const url='https://would.for-you-always.my.id/form/crush-note-'+('a'.repeat(24))+'#token='+('b'.repeat(64));
const row={product_id:'confession-page_dfy',status:'ready',customer_action_type:'form',form_url:url,customer_action_url:url};
test('paid explicit Confession form action works for single and item views without exposing Studio',()=>{
 assert.deepEqual(read({...row,studio_url:'https://would.for-you-always.my.id/studio/private'},'paid'),{url});assert.deepEqual(read({items:[row]},'paid'),{url});
});
test('old DFY, Self Edit, other gifts and unpaid states keep their original flow',()=>{
 assert.equal(read({...row,customer_action_type:null},'paid'),null);assert.equal(read({...row,product_id:'confession-page'},'paid'),null);assert.equal(read({...row,product_id:'letter_dfy'},'paid'),null);for(const status of ['pending','expired','refunded'])assert.equal(read(row,status),null);
});
test('preparing/failed forms never fall back to Studio or an untrusted link',()=>{
 assert.deepEqual(read({...row,status:'needs_review',form_url:null,customer_action_url:null},'paid'),{url:null});
 for(const bad of ['https://evil.invalid/form/a','https://would.for-you-always.my.id/studio/private',url.replace('#token=','#other='),url.replace('https://','javascript://'),url.replace('/form/','/form/../api/')])assert.deepEqual(read({...row,form_url:bad,customer_action_url:bad},'paid'),{url:null});
});
