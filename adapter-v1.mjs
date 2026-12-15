// dsh 0.2.2-rc.5 service contract. Keep version-sensitive logic here.
import {createHash} from 'node:crypto';
import {host,sharp} from './runtime.mjs';
import {guard} from './guard.mjs';
const local=await host('@deepseek-ai/dsh-attachment-local/lib/index.js');
const {AttachmentError}=await host('@deepseek-ai/dsh-attachment/lib/index.js');
const keep=t=>t==='image/png'||t==='image/jpeg';
const digest=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
function check(ok,key){if(!ok)throw Error('image-guard: unsupported dsh contract: '+key)}
async function prepare(s,input){
  const {mediaType,name}=input, limits=s.imageLimits;
  if(!keep(mediaType))return local.prepareImageFile(input,limits,s.normalizationPolicy);
  if(input.data.byteLength>limits.maxImageBytes)throw new AttachmentError('Image too large','IMAGE_TOO_LARGE');
  const data=Buffer.from(input.data);
  let m;
  try{
    const image=sharp(data,{failOn:'error',limitInputPixels:limits.maxImagePixels});
    m=await image.metadata();
    if('image/'+m.format!==mediaType)throw new AttachmentError('MIME mismatch','IMAGE_TYPE_MISMATCH');
    if(Math.max(m.width,m.height)>limits.maxImageDimension)throw new AttachmentError('Image dimensions exceed limit','IMAGE_DIMENSION_TOO_LARGE');
    await image.raw().toBuffer();
  }catch(err){if(err instanceof AttachmentError)throw err;throw new AttachmentError('Invalid image','INVALID_IMAGE',{cause:err})}
  const [width,height]=m.orientation>=5?[m.height,m.width]:[m.width,m.height];
  const clean=name?.split(/[\/\\]/).pop().replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,255);
  return {data,ref:{attachmentId:digest(data),mediaType,width,height,bytes:data.length,...clean?{name:clean}:{}}};
}
export function install(s,llm){
  check(s?.compression?.run && s.root && s.imageLimits?.maxImagePixels && s.validateImageBatch,'attachment-local');
  check(llm?.adapters instanceof Map,'llm.adapters');
  for(const k of ['prepareImageFile','commitPreparedImageFile','requestImageVariantId'])check(typeof local[k]==='function',k);
  const undo=[],seen=new WeakSet();
  function wrap(obj,k,build){
    const prior=Object.getOwnPropertyDescriptor(obj,k);
    check(typeof obj[k]==='function',k);
    const fn=build(obj[k]);
    Object.defineProperty(obj,k,{configurable:true,writable:true,value:fn});
    undo.push(()=>{if(Object.getOwnPropertyDescriptor(obj,k)?.value===fn){if(prior)Object.defineProperty(obj,k,prior);else delete obj[k]}});
  }
  const dispose=()=>{while(undo.length)undo.pop()()};
  function attach(a){
    if(!a||seen.has(a)||!(a.constructor.name==='PiAiAdapter'||(a.streamWithSnapshot&&a.modelOf&&a.profileOf)))return;
    wrap(a,'streamWithSnapshot',orig=>function(options,snapshot){
      const models=snapshot.models;
      check(typeof models.streamSimple==='function','models.streamSimple');
      const facade=Object.create(models);
      Object.defineProperty(facade,'getModel',{value:(...args)=>models.getModel(...args)});
      Object.defineProperty(facade,'streamSimple',{value(model,context,opts){
        if(!['openai-completions','openai-responses'].includes(model.api))return models.streamSimple(model,context,opts);
        return models.streamSimple(model,context,{...opts,async onPayload(body,descriptor){
          const result=await opts?.onPayload?.(body,descriptor);
          return guard(result===undefined?body:result);
        }});
      }});
      return orig.call(this,options,{...snapshot,models:facade});
    });
    seen.add(a);
  }
  try{
    for(const registration of llm.adapters.values())attach(registration.adapter);
    wrap(llm,'registerAdapter',orig=>function(routes,a,...rest){attach(a);return orig.call(this,routes,a,...rest)});
    const stage=input=>s.compression.run(()=>prepare(s,input));
    const commit=item=>local.commitPreparedImageFile(s.root,item);
    wrap(s,'validateImage',()=>async input=>{await stage(input)});
    wrap(s,'saveImage',()=>async input=>commit(await stage(input)));
    wrap(s,'saveImages',()=>async inputs=>{
      s.validateImageBatch(inputs);
      const ready=await Promise.all(inputs.map(stage)),refs=[];
      for(const item of ready)refs.push(await commit(item));return refs;
    });
    wrap(s,'requestVersion',orig=>async function(ref,target,stored,signal){
      if(!keep(ref.mediaType))return orig.call(this,ref,target,stored,signal);
      signal?.throwIfAborted();
      const variantId=local.requestImageVariantId(ref,target,this.requestImageResizePolicy);
      const {data}=stored??await this.readImage(ref,signal);
      const {depth,space,hasAlpha}=await sharp(data,{limitInputPixels:false}).metadata();
      signal?.throwIfAborted();
      return {variantId,attachment:ref,data,mediaType:ref.mediaType,bytes:data.byteLength,width:ref.width,height:ref.height,depth,space,hasAlpha};
    });
    return dispose;
  }catch(error){dispose();throw error}
}
