import {install} from './adapter-v1.mjs';
export const name='dsh-image-guard';
export const inject=['attachments','llm'];
export function apply(ctx){
  ctx.effect(()=>install(ctx.get('attachments'),ctx.get('llm')));
  ctx.logger.info('image-guard: attachment + pi-ai compatibility layer active');
}
