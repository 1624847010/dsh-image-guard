import {createRequire} from 'node:module';
import {resolve,sep} from 'node:path';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const roots=process.env.DSH_IMAGE_GUARD_ROOT?[process.env.DSH_IMAGE_GUARD_ROOT]:[
  ...Array.from({length:8},(_,i)=>resolve(process.argv[1]||'.','..','../'.repeat(i))),
  ...(process.env.DSH_INSTALL_DIR?[resolve(process.env.DSH_INSTALL_DIR,'../../..')]:[]),
  ...(process.resourcesPath?[resolve(process.resourcesPath,'app.asar/dsh')]:[]),
  process.cwd(),'/Applications/DeepSeek Harness.app/Contents/Resources/app/dsh'];
const root=roots.find(r=>existsSync(resolve(r,'node_modules/@deepseek-ai/dsh-attachment-local/lib/index.js')));
if(!root) throw Error('image-guard: set DSH_IMAGE_GUARD_ROOT to the dsh directory containing node_modules');
export const modules=resolve(root,'node_modules')+sep;
export const host=relative=>import(pathToFileURL(resolve(modules,relative)).href);
export const sharp=createRequire(resolve(modules,'@deepseek-ai/dsh-attachment-local/lib/index.js'))('sharp');
