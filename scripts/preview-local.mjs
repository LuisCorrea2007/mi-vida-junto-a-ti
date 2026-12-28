// Build a Node target for local QA instead of trying to run the Cloudflare worker as Vite SSR.
import { spawnSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
const env={...process.env,NITRO_PRESET:"node-server",HOST:process.env.HOST||"127.0.0.1",PORT:process.env.PORT||"8080"};
const build=spawnSync(process.execPath,["node_modules/vite/bin/vite.js","build"],{env,stdio:"inherit"});
if(build.status!==0||!existsSync(".output/server/index.mjs"))process.exit(build.status||1);
const child=spawn(process.execPath,[".output/server/index.mjs"],{env,stdio:"inherit"});
for(const signal of ["SIGINT","SIGTERM"])process.on(signal,()=>child.kill(signal));
child.on("exit",code=>process.exit(code??0));
