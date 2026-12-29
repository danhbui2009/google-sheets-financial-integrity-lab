import { access, readFile } from 'node:fs/promises';
import { SCHEMAS, TYPES, STATES, IntegrityLab } from './core/engine.js';
const required=['src/core/engine.js','src/apps-script/appsscript.json','docs/SPREADSHEET_SCHEMA.md','test/core.test.js','README.md'];
for(const file of required)await access(file);
const manifest=JSON.parse(await readFile('src/apps-script/appsscript.json','utf8'));
const lab=new IntegrityLab();
const checks={node:process.version,mode:'LOCAL_MOCK',schema_sheets:Object.keys(SCHEMAS).length,transaction_types:TYPES.length,states:STATES.length,apps_script_runtime:manifest.runtimeVersion,apps_script_source_present:true,live_google_access:'NOT_VERIFIED',credentials_scan:'run npm test for synthetic-only/source assertions'};
console.log(JSON.stringify({status:'PASS',checks},null,2));
