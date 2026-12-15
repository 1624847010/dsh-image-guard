import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {host,sharp} from './runtime.mjs';
import * as plugin from './index.mjs';
const load=n=>host('@deepseek-ai/'+n+'/lib/index.js');
const {Context}=await load('cordis');
const {LocalAttachmentStore}=await load('dsh-attachment-local');
const {LlmRuntime}=await load('dsh-llm');
const {PiAiAdapter}=await load('dsh-llm-pi-ai');
const home=await mkdtemp(join(tmpdir(),'guard-'));
const c=new Context, llm=new LlmRuntime(c,{});
const s=new LocalAttachmentStore(c,{dshHome:home,normalizedImageMaxBytes:10});
const adapter=new PiAiAdapter({profiles:()=>new Map()});
const original=adapter.streamWithSnapshot;
llm.registerAdapter(['fixture'],adapter);
const old=s.saveImage, reg=llm.registerAdapter;
const f=c.plugin(plugin);
try{
 await new Promise(setImmediate);
 assert.notEqual(old,s.saveImage);assert.notEqual(original,adapter.streamWithSnapshot);
 const im=sharp({create:{width:64,height:64,channels:4,background:'#aabbcc80'}});
 const inputs=await Promise.all(['png','jpeg'].map(async fmt=>({data:await im.clone()[fmt]().withMetadata().toBuffer(),mediaType:'image/'+fmt})));
 const refs=await s.saveImages(inputs);
 for(const [i,ref] of refs.entries()){
  const out=await s.readImageRequest(ref,{width:1,height:1,maxBytes:10});
  assert.deepEqual(Buffer.from(out.data),inputs[i].data);
 }
 await assert.rejects(s.saveImage({...inputs[0],mediaType:'image/jpeg'}));
 console.log('PASS Cordis load, real storage, MIME validation');
 const a=new PiAiAdapter({profiles:()=>new Map()});
 a.streamWithSnapshot=(o,snap)=>snap.models.streamSimple(o.model,{},o.opts);
 llm.registerAdapter(['late'],a);
 const snap={models:{streamSimple:(m,c,opts)=>opts}};
 const w='data:image/webp;base64,'+(await im.webp().toBuffer()).toString('base64');
 for(const api of ['openai-completions','openai-responses']){
  const opts=a.streamWithSnapshot({model:{api},opts:{onPayload:async b=>({...b,stream:true})}},snap);
  const b=await opts.onPayload({input:[{image_url:w}]});
  assert(b.stream);assert.match(b.input[0].image_url,/^data:image\/png;/);
 }
 assert.equal(a.streamWithSnapshot({model:{api:'other'},opts:42},snap),42);
 console.log('PASS dynamic adapter, callback chaining, route isolation');
 let wire;
 const server=createServer(async(req,res)=>{
   let raw='';for await(const part of req)raw+=part;
   wire=JSON.parse(raw);res.writeHead(400,{'content-type':'application/json'});res.end('{}');
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{
  adapter.config.resolveApiKey=async()=>'fixture';
  for(const protocol of ['responses','completions']){
   wire=undefined;
   const {streamSimple}=await host('@earendil-works/pi-ai/dist/api/openai-'+protocol+'.js');
   const model={api:'openai-'+protocol,id:'gpt-6.3-astra',name:'fixture',provider:'openai',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',input:['text','image'],reasoning:false,maxTokens:4096,contextWindow:8192};
   const snapshot={profiles:new Map([['fixture',{modelErrors:new Map(),streamIdleTimeoutMs:5000,headers:{}}]]),models:{getModel:()=>model,streamSimple(m,context,opts){
     // Simulate a historic WebP immediately before the real pi-ai serializer.
     context.messages=[{role:'user',timestamp:Date.now(),content:[{type:'image',mimeType:'image/webp',data:w.split(',')[1]}]}];
     return streamSimple(m,context,opts);
   }}};
   const events=[];
   for await(const event of adapter.streamWithSnapshot({model:model.id,provider:'fixture',messages:[]},snapshot))events.push(event);
   assert(wire,JSON.stringify(events).slice(0,300));assert.equal(wire.model,model.id);
   const json=JSON.stringify(wire);assert(!json.includes('image/webp'));assert(json.includes('data:image/png;base64,'));
   console.log('PASS native HTTP '+protocol);
  }
 }finally{server.close()}
}finally{await f.dispose();await rm(home,{recursive:true,force:true})}
assert.equal(s.saveImage,old);assert.equal(llm.registerAdapter,reg);assert.equal(adapter.streamWithSnapshot,original);
console.log('PASS native unload');
