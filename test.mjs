import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {modules} from './runtime.mjs';
import {sharp,guard} from './guard.mjs';
const pic=sharp(randomBytes(256*256*4),{raw:{width:256,height:256,channels:4}});
const png=await pic.clone().png().toBuffer(), jpg=await pic.clone().jpeg().toBuffer(), webp=await pic.clone().webp().toBuffer();
const uri=(fmt,b)=>'data:image/'+fmt+';base64,'+b.toString('base64');
const p=uri('png',png),j=uri('jpeg',jpg),w=uri('webp',webp);
async function valid(url,fmt){
 assert(url.startsWith('data:image/'+fmt+';base64,'));
 const im=sharp(Buffer.from(url.split(',')[1],'base64'));
 assert.equal((await im.metadata()).format,fmt);
 assert.equal((await im.raw().toBuffer({resolveWithObject:true})).info.width,256);
}
const body={model:'gpt-6.3-astra',tools:[{name:'x'}],input:[{content:[{image_url:p},{image_url:w}]}],messages:[{text:w,image_url:{url:w,detail:'high'}},{image_url:j},{image_url:'https://example.org/a.png'}]};
const expected=structuredClone(body);
await guard(body);
for(const url of [body.input[0].content[1].image_url,body.messages[0].image_url.url]) await valid(url,'png');
expected.input[0].content[1].image_url=body.input[0].content[1].image_url;
expected.messages[0].image_url.url=body.messages[0].image_url.url;
assert.deepEqual(body,expected);
const small={input:[{image_url:w}]};await guard(small,160000);await valid(small.input[0].image_url,'jpeg');
await assert.rejects(guard({messages:[{image_url:p},{image_url:p}]},p.length+1),/exceed/);
console.log('PASS PNG/JPEG unchanged, WebP -> PNG, JPEG fallback, budget, fields');

let captured;
const server=createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;captured=JSON.parse(raw);res.writeHead(400,{'content-type':'application/json'});res.end('{}')});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
try{for(const api of ['responses','completions']){
 captured=null;
 const {streamSimple}=await import(modules+'@earendil-works/pi-ai/dist/api/openai-'+api+'.js');
 const model={id:body.model,name:'test',api:'openai-'+api,provider:'openai',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',input:['text','image'],reasoning:false,maxTokens:4096,contextWindow:8192};
 const result=await streamSimple(model,{messages:[{role:'user',timestamp:Date.now(),content:[{type:'image',mimeType:'image/webp',data:webp.toString('base64')}]}]},{apiKey:'mock',onPayload:body=>guard(body)}).result();
 assert(captured,result.errorMessage);assert.equal(captured.model,body.model);
 assert(!JSON.stringify(captured).includes('image/webp'));
 const url=JSON.stringify(captured).match(/data:image\/png;base64,[A-Za-z0-9+/=]+/)?.[0];await valid(url,'png');console.log('PASS HTTP '+api);
}}finally{server.close()}
