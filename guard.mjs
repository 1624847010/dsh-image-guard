import {sharp} from './runtime.mjs';
export {sharp} from './runtime.mjs';
const cap=20*1024*1024;
const uri=(mime,b)=>'data:image/'+mime+';base64,'+b.toString('base64');
export async function guard(body,limit=cap){
  const stack=[body.input,body.messages], edits=[];
  let total=0;
  while(stack.length){
    const obj=stack.pop();
    if(!obj || typeof obj!=='object') continue;
    stack.push(...Object.values(obj));
    const [slot,key]=typeof obj.image_url==='string'?[obj,'image_url']:[obj.image_url,'url'];
    const url=slot?.[key];
    if(typeof url!=='string'||!/^data:/i.test(url)) continue;
    const header=/^data:[^,]*;base64,/i.exec(url)?.[0];
    if(!header) throw Error('Expected base64 image');
    const encoded=url.slice(header.length).replace(/\s/g,'');
    const bytes=Buffer.from(encoded,'base64');
    if(!encoded || bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,'')) throw Error('Invalid image base64');
    const image=sharp(bytes,{limitInputPixels:64000000});
    const {format}=await image.metadata();
    if(format==='png'||format==='jpeg'){
      const value=header.toLowerCase()==='data:image/'+format+';base64,'?url:uri(format,bytes);
      total+=Buffer.byteLength(value);
      if(value!==url) edits.push({slot,key,value});
    }else{
      const value=uri('png',await image.autoOrient().png().toBuffer());
      total+=value.length;
      edits.push({slot,key,value,bytes});
    }
  }
  for(const e of edits.filter(x=>x.bytes).sort((a,b)=>b.value.length-a.value.length)){
    if(total<=limit) break;
    const jpg=uri('jpeg',await sharp(e.bytes,{limitInputPixels:64000000}).autoOrient().flatten({background:'white'}).jpeg({quality:92}).toBuffer());
    if(jpg.length<e.value.length){total+=jpg.length-e.value.length;e.value=jpg;}
  }
  if(total>limit) throw Error('Inline images exceed '+limit+' bytes; split the request');
  for(const e of edits) e.slot[e.key]=e.value;
  return body;
}
