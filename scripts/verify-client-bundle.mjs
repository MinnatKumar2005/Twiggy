import {readFileSync,readdirSync,existsSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {parse} from "dotenv";
const key=parse(readFileSync("apps/web/.env.local")).GEMINI_API_KEY;
if(!key)throw new Error("No configured Gemini key available for the negative bundle check");
const root="apps/web/.next/static";if(!existsSync(root))throw new Error("Build the production app before scanning client assets");
const files=[];function walk(path){for(const entry of readdirSync(path,{withFileTypes:true})){const file=join(path,entry.name);if(entry.isDirectory())walk(file);else files.push(file);}}walk(root);
const matches=files.filter(file=>readFileSync(file).includes(Buffer.from(key)));
const report={checkedAt:new Date().toISOString(),status:matches.length?"FAIL":"PASS",filesChecked:files.length,credentialValuePublished:false,matches,scope:"Configured server Gemini key searched as raw bytes in production client static assets; no credential value included in report."};mkdirSync("data/submission",{recursive:true});writeFileSync("data/submission/client-bundle.json",JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(matches.length)process.exitCode=1;
