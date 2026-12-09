/* Import already-approved fictional catalog JSON into an existing dedicated local workspace. */
import {lstatSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {pathToFileURL} from "node:url";
import {openSyntheticStore} from "./local-state.mjs";
import {ApprovedCatalog} from "./approved-catalog.mjs";
export function importSyntheticCatalog({synthetic,stateDir,snapshotPath,now=Date.now()}={}){
 if(synthetic!==true||typeof stateDir!=="string"||!stateDir.trim()||typeof snapshotPath!=="string"||!snapshotPath.trim())throw Error("Explicit synthetic state and snapshot required");
 const st=lstatSync(snapshotPath);if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>20000)throw Error("Invalid bounded snapshot file");
 const snapshot=JSON.parse(readFileSync(snapshotPath,"utf8"));const check=new ApprovedCatalog({synthetic:true,snapshot});
 if(check.status(now).status!=="current")throw Error("Import requires a currently effective approved synthetic snapshot");
 const db=lstatSync(join(stateDir,"synthetic-receptionist.sqlite"));if(!db.isFile()||db.isSymbolicLink())throw Error("Existing dedicated synthetic workspace required");
 const opened=openSyntheticStore({synthetic:true,stateDir,now});
 try{return opened.importCatalog(snapshot,now)}finally{opened.store.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const {values}=parseArgs({strict:true,options:{synthetic:{type:"boolean"},"state-dir":{type:"string"},snapshot:{type:"string"}}});
 console.log(JSON.stringify(importSyntheticCatalog({synthetic:values.synthetic,stateDir:values["state-dir"],snapshotPath:values.snapshot}),null,2))
 }catch(e){console.error(e.message);process.exitCode=1}
}
