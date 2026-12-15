import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
const desktop="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness";
const exe=process.env.DSH_NODE_EXECUTABLE || (existsSync(desktop)?desktop:process.execPath);
const scripts=process.argv.slice(2);
for(const file of scripts.length?scripts:["native-test.mjs","test.mjs"]){
 const result=spawnSync(exe,[file],{stdio:"inherit",env:{...process.env,ELECTRON_RUN_AS_NODE:"1"}});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status??1);
}